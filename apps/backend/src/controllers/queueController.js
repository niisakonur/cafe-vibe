const { z } = require("zod");
const { v4: uuidv4 } = require("uuid");
const prisma = require("../db/prisma");
const queueService = require("../services/queueService");

const addTrackSchema = z.object({
  sessionId: z.string().min(8),
  track: z.object({
    uri: z.string().regex(/^spotify:track:[a-zA-Z0-9]+$/),
    name: z.string().min(1),
    artist: z.string().min(1),
    albumArt: z.string().url().nullable().optional(),
    durationMs: z.number().int().nonnegative().optional(),
  }),
});

const voteSchema = z.object({
  sessionId: z.string().min(8),
  trackUri: z.string().regex(/^spotify:track:[a-zA-Z0-9]+$/),
  // Approval voting: only +1 (toggles off if already approved by this session).
  direction: z.literal(1),
});

/** Customer scans QR → backend mints a sessionId and tracks it in Redis. */
async function createSession(req, res, next) {
  try {
    const cafe = await prisma.cafe.findUnique({ where: { slug: req.params.slug } });
    if (!cafe) return res.status(404).json({ error: "Cafe not found" });
    const sessionId = uuidv4();
    await queueService.touchSession(cafe.slug, sessionId);
    res.status(201).json({ sessionId });
  } catch (e) {
    next(e);
  }
}

async function getQueue(req, res, next) {
  try {
    const cafe = await prisma.cafe.findUnique({ where: { slug: req.params.slug } });
    if (!cafe) return res.status(404).json({ error: "Cafe not found" });
    const sessionId = req.query.sessionId?.toString() || null;
    const queue = await queueService.getQueue(cafe.slug, sessionId);
    const nowPlaying = await queueService.getNowPlaying(cafe.slug);
    const activeUsers = await queueService.activeUserCount(cafe.slug);
    res.json({ queue, nowPlaying, activeUsers });
  } catch (e) {
    next(e);
  }
}

async function addTrack(req, res, next) {
  try {
    const body = addTrackSchema.parse(req.body);
    const cafe = await prisma.cafe.findUnique({ where: { slug: req.params.slug } });
    if (!cafe) return res.status(404).json({ error: "Cafe not found" });
    await queueService.touchSession(cafe.slug, body.sessionId);
    await queueService.addTrack(cafe.slug, body.track, body.sessionId);
    // Personal queue for the HTTP responder (includes their own myVote).
    const personalQueue = await queueService.getQueue(cafe.slug, body.sessionId);
    // Broadcast without per-user myVote — each client merges with its local state.
    const broadcastQueue = await queueService.getQueue(cafe.slug, null);

    const io = req.app.get("io");
    io?.to(`cafe:${cafe.slug}`).emit("queue:updated", { queue: broadcastQueue });

    res.status(201).json({ queue: personalQueue });
  } catch (e) {
    if (e.name === "ZodError") {
      return res.status(400).json({ error: "Validation failed", details: e.errors });
    }
    next(e);
  }
}

async function vote(req, res, next) {
  try {
    const body = voteSchema.parse(req.body);
    const cafe = await prisma.cafe.findUnique({ where: { slug: req.params.slug } });
    if (!cafe) return res.status(404).json({ error: "Cafe not found" });
    await queueService.touchSession(cafe.slug, body.sessionId);
    const votes = await queueService.vote(cafe.slug, body.trackUri, body.sessionId, body.direction);
    if (votes === null) return res.status(404).json({ error: "Track no longer in queue" });
    const personalQueue = await queueService.getQueue(cafe.slug, body.sessionId);
    const broadcastQueue = await queueService.getQueue(cafe.slug, null);

    const io = req.app.get("io");
    io?.to(`cafe:${cafe.slug}`).emit("queue:updated", { queue: broadcastQueue });

    res.json({ votes, queue: personalQueue });
  } catch (e) {
    if (e.name === "ZodError") {
      return res.status(400).json({ error: "Validation failed", details: e.errors });
    }
    next(e);
  }
}

/** Owner-only: clear the queue for one of my cafes */
async function clear(req, res, next) {
  try {
    const cafe = await prisma.cafe.findFirst({
      where: { id: req.params.id, ownerId: req.ownerId },
    });
    if (!cafe) return res.status(404).json({ error: "Cafe not found" });
    await queueService.clearCafe(cafe.slug);
    const io = req.app.get("io");
    io?.to(`cafe:${cafe.slug}`).emit("queue:updated", { queue: [] });
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
}

module.exports = { createSession, getQueue, addTrack, vote, clear };
