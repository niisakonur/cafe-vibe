const { Server } = require("socket.io");
const queueService = require("../services/queueService");
const env = require("../config/env");

/**
 * Socket.io rooms model:
 *   one room per cafe — `cafe:{slug}`
 *   customers join with { cafeSlug, sessionId }
 *   the server broadcasts `queue:updated`, `now_playing`, `active_users` to the room
 */
function attachSockets(httpServer) {
  const io = new Server(httpServer, {
    cors: {
      origin: env.webOrigin,
      methods: ["GET", "POST"],
    },
  });

  io.on("connection", (socket) => {
    socket.data.cafeSlug = null;
    socket.data.sessionId = null;

    socket.on("join_cafe", async ({ cafeSlug, sessionId }, ack) => {
      try {
        if (!cafeSlug || !sessionId) {
          return ack?.({ ok: false, error: "Missing cafeSlug or sessionId" });
        }
        socket.join(`cafe:${cafeSlug}`);
        socket.data.cafeSlug = cafeSlug;
        socket.data.sessionId = sessionId;
        await queueService.touchSession(cafeSlug, sessionId);

        const queue = await queueService.getQueue(cafeSlug, sessionId);
        const nowPlaying = await queueService.getNowPlaying(cafeSlug);
        const activeUsers = await queueService.activeUserCount(cafeSlug);
        ack?.({ ok: true, queue, nowPlaying, activeUsers });

        io.to(`cafe:${cafeSlug}`).emit("active_users", { count: activeUsers });
      } catch (e) {
        console.error("[socket] join_cafe error", e);
        ack?.({ ok: false, error: e.message });
      }
    });

    socket.on("vote", async ({ trackUri, direction }, ack) => {
      try {
        const { cafeSlug, sessionId } = socket.data;
        if (!cafeSlug || !sessionId) return ack?.({ ok: false, error: "Not joined" });
        await queueService.touchSession(cafeSlug, sessionId);
        const score = await queueService.vote(cafeSlug, trackUri, sessionId, direction);
        if (score === null) return ack?.({ ok: false, error: "Track not in queue" });
        // Broadcast without per-user myVote; each client preserves its own.
        const queue = await queueService.getQueue(cafeSlug, null);
        io.to(`cafe:${cafeSlug}`).emit("queue:updated", { queue });
        ack?.({ ok: true });
      } catch (e) {
        ack?.({ ok: false, error: e.message });
      }
    });

    socket.on("heartbeat", async (_, ack) => {
      try {
        const { cafeSlug, sessionId } = socket.data;
        if (cafeSlug && sessionId) {
          await queueService.touchSession(cafeSlug, sessionId);
        }
        ack?.({ ok: true });
      } catch (e) {
        ack?.({ ok: false, error: e.message });
      }
    });

    socket.on("disconnect", () => {
      // Sessions naturally expire by score in the sorted set; no immediate cleanup needed.
    });
  });

  return io;
}

module.exports = { attachSockets };
