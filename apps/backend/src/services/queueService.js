const redis = require("../db/redis");

/**
 * Queue model in Redis (per cafe, identified by slug):
 *   cafe:{slug}:queue                 — sorted set, score = total votes, member = trackUri
 *   cafe:{slug}:track:{uri}           — hash, track metadata (name, artist, albumArt, addedBy, addedAt)
 *   cafe:{slug}:track:{uri}:voters    — hash, sessionId → vote direction (1 or -1)
 *   cafe:{slug}:sessions              — sorted set, score = last seen ts, member = sessionId
 *   cafe:{slug}:nowplaying            — JSON string of currently playing track metadata
 */

const k = {
  queue: (slug) => `cafe:${slug}:queue`,
  trackMeta: (slug, uri) => `cafe:${slug}:track:${uri}`,
  trackVoters: (slug, uri) => `cafe:${slug}:track:${uri}:voters`,
  sessions: (slug) => `cafe:${slug}:sessions`,
  nowPlaying: (slug) => `cafe:${slug}:nowplaying`,
};

const SESSION_TTL_SEC = 60 * 60; // 1 hour
const ACTIVE_WINDOW_SEC = 5 * 60; // a session is "active" if it pinged within 5 min

async function touchSession(slug, sessionId) {
  const now = Date.now();
  await redis.zadd(k.sessions(slug), now, sessionId);
  // prune stale sessions opportunistically
  await redis.zremrangebyscore(k.sessions(slug), 0, now - SESSION_TTL_SEC * 1000);
}

async function activeUserCount(slug) {
  const cutoff = Date.now() - ACTIVE_WINDOW_SEC * 1000;
  return redis.zcount(k.sessions(slug), cutoff, "+inf");
}

async function addTrack(slug, track, addedBy) {
  const { uri, name, artist, albumArt, durationMs } = track;
  // If already in queue, don't reset its score — just refresh metadata.
  const exists = await redis.zscore(k.queue(slug), uri);
  if (exists === null) {
    await redis.zadd(k.queue(slug), 0, uri);
  }
  await redis.hset(k.trackMeta(slug, uri), {
    uri,
    name,
    artist,
    albumArt: albumArt || "",
    durationMs: String(durationMs || 0),
    addedBy: addedBy || "anonymous",
    addedAt: String(Date.now()),
  });
  // The session that added a track automatically gives it +1.
  if (addedBy) {
    await vote(slug, uri, addedBy, 1);
  }
}

/**
 * Approval voting: each session can either approve a track (+1) or withdraw
 * its approval (toggle off). No downvotes — a single griefer can't silence
 * other songs by spamming negatives.
 *
 * Returns the new total votes for the track (or null if track no longer in queue).
 */
async function vote(slug, uri, sessionId, direction) {
  if (direction !== 1) {
    throw new Error("Approval voting only accepts direction=1");
  }
  const score = await redis.zscore(k.queue(slug), uri);
  if (score === null) return null;

  const alreadyApproved = (await redis.hget(k.trackVoters(slug, uri), sessionId)) === "1";

  let delta;
  if (alreadyApproved) {
    // Toggle off — withdraw the approval.
    await redis.hdel(k.trackVoters(slug, uri), sessionId);
    delta = -1;
  } else {
    await redis.hset(k.trackVoters(slug, uri), sessionId, "1");
    delta = 1;
  }
  await redis.zincrby(k.queue(slug), delta, uri);
  return parseFloat(await redis.zscore(k.queue(slug), uri));
}

/**
 * Read the top-voted track WITHOUT removing it. Used by the queue feeder so
 * that a transient failure (e.g. NO_ACTIVE_DEVICE) doesn't lose the track's
 * vote score and metadata.
 */
async function peekTop(slug) {
  const top = await redis.zrange(k.queue(slug), 0, 0, "REV", "WITHSCORES");
  if (!top.length) return null;
  const uri = top[0];
  const votes = parseFloat(top[1]);
  const meta = await redis.hgetall(k.trackMeta(slug, uri));
  if (!meta || !meta.uri) return null;
  return { ...meta, votes };
}

/**
 * Atomically remove a track from the queue and its associated metadata.
 * Called by the feeder ONLY after Spotify has accepted the push.
 */
async function removeTrack(slug, uri) {
  await redis.zrem(k.queue(slug), uri);
  await redis.del(k.trackMeta(slug, uri));
  await redis.del(k.trackVoters(slug, uri));
}

/**
 * Read the queue (sorted by votes desc) with metadata.
 * Includes per-track vote count and (optionally) the requesting session's vote.
 */
async function getQueue(slug, requestingSessionId = null) {
  const raw = await redis.zrange(k.queue(slug), 0, -1, "REV", "WITHSCORES");
  const out = [];
  for (let i = 0; i < raw.length; i += 2) {
    const uri = raw[i];
    const votes = parseFloat(raw[i + 1]);
    const meta = await redis.hgetall(k.trackMeta(slug, uri));
    if (!meta || !meta.uri) continue;
    let myVote = 0;
    if (requestingSessionId) {
      const v = await redis.hget(k.trackVoters(slug, uri), requestingSessionId);
      myVote = v === "1" ? 1 : 0;
    }
    out.push({
      uri,
      name: meta.name,
      artist: meta.artist,
      albumArt: meta.albumArt || null,
      durationMs: parseInt(meta.durationMs || "0", 10),
      addedBy: meta.addedBy,
      addedAt: parseInt(meta.addedAt || "0", 10),
      votes,
      myVote,
    });
  }
  return out;
}

async function setNowPlaying(slug, track) {
  if (!track) {
    await redis.del(k.nowPlaying(slug));
    return;
  }
  await redis.set(k.nowPlaying(slug), JSON.stringify(track), "EX", 60 * 30);
}

async function getNowPlaying(slug) {
  const raw = await redis.get(k.nowPlaying(slug));
  return raw ? JSON.parse(raw) : null;
}

async function clearCafe(slug) {
  const queueKey = k.queue(slug);
  const uris = await redis.zrange(queueKey, 0, -1);
  for (const uri of uris) {
    await redis.del(k.trackMeta(slug, uri));
    await redis.del(k.trackVoters(slug, uri));
  }
  await redis.del(queueKey);
  await redis.del(k.sessions(slug));
  await redis.del(k.nowPlaying(slug));
}

module.exports = {
  touchSession,
  activeUserCount,
  addTrack,
  vote,
  peekTop,
  removeTrack,
  getQueue,
  setNowPlaying,
  getNowPlaying,
  clearCafe,
};
