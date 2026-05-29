const prisma = require("../db/prisma");
const env = require("../config/env");
const spotify = require("./spotifyService");
const queueService = require("./queueService");

/**
 * Periodically: for every cafe that has Spotify connected, check the currently playing
 * track. If we are within `pushThresholdSec` of the end (or nothing is playing), push the
 * top-voted track from our Redis queue into Spotify's player queue and log it to history.
 *
 * This is intentionally simple — one tick per interval, sequential per cafe. It scales
 * fine for a portfolio MVP and a few dozen cafes; for production you'd want per-cafe
 * locking or a queue worker (BullMQ etc).
 */
function startQueueFeeder(io) {
  const handle = setInterval(() => tick(io).catch((e) => console.error("[feeder]", e)), env.queueFeeder.intervalMs);
  console.log(`[feeder] started — tick every ${env.queueFeeder.intervalMs}ms`);
  return () => clearInterval(handle);
}

async function tick(io) {
  const cafes = await prisma.cafe.findMany({
    where: { spotifyAccessToken: { not: null } },
  });

  for (const cafe of cafes) {
    try {
      const playing = await spotify.getCurrentlyPlaying(cafe);

      // Update now-playing cache + broadcast if changed.
      const prev = await queueService.getNowPlaying(cafe.slug);
      const curr = playing?.track || null;
      const changed =
        (prev?.uri || null) !== (curr?.uri || null) ||
        Math.abs((prev?.progressMs || 0) - (playing?.progressMs || 0)) > env.queueFeeder.intervalMs * 1.5;
      if (curr) {
        await queueService.setNowPlaying(cafe.slug, {
          ...curr,
          progressMs: playing.progressMs,
          isPlaying: playing.isPlaying,
        });
      } else {
        await queueService.setNowPlaying(cafe.slug, null);
      }
      if (changed) {
        io.to(`cafe:${cafe.slug}`).emit("now_playing", {
          nowPlaying: curr ? { ...curr, progressMs: playing.progressMs, isPlaying: playing.isPlaying } : null,
        });
      }

      // Decide whether to push the next track into Spotify's queue.
      const shouldPush =
        !playing ||
        !playing.isPlaying ||
        playing.msRemaining < env.queueFeeder.pushThresholdSec * 1000;

      if (!shouldPush) continue;

      // Peek (do NOT pop) so a transient failure leaves vote score intact.
      const top = await queueService.peekTop(cafe.slug);
      if (!top) continue;

      try {
        await spotify.addToSpotifyQueue(cafe, top.uri);
      } catch (e) {
        // Most common cause: no active device on the cafe's Spotify account.
        // Leave the track in the queue with its score untouched; we'll retry next tick.
        console.warn(`[feeder] could not push to Spotify for cafe ${cafe.slug}:`, e.message);
        continue;
      }

      // Only commit the removal after Spotify has accepted the push.
      await queueService.removeTrack(cafe.slug, top.uri);

      await prisma.historyLog.create({
        data: {
          cafeId: cafe.id,
          trackUri: top.uri,
          trackName: top.name,
          artist: top.artist,
          albumArt: top.albumArt || null,
          votes: Math.round(top.votes || 0),
        },
      });

      // Broadcast the updated (now shorter) queue.
      const queue = await queueService.getQueue(cafe.slug);
      io.to(`cafe:${cafe.slug}`).emit("queue:updated", { queue });
    } catch (e) {
      console.warn(`[feeder] cafe ${cafe.slug} tick failed:`, e.message);
    }
  }
}

module.exports = { startQueueFeeder };
