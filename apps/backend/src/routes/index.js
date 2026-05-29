const express = require("express");
const rateLimit = require("express-rate-limit");
const { requireOwner } = require("../middleware/auth");

const authController = require("../controllers/authController");
const cafeController = require("../controllers/cafeController");
const spotifyController = require("../controllers/spotifyController");
const queueController = require("../controllers/queueController");
const analyticsController = require("../controllers/analyticsController");

const router = express.Router();

const customerLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60, // 60 req/min/IP for the customer endpoints
  standardHeaders: true,
  legacyHeaders: false,
});

// --- Health ---
router.get("/health", (req, res) => res.json({ ok: true, ts: Date.now() }));

// --- Owner auth ---
router.post("/auth/register", authController.register);
router.post("/auth/login", authController.login);

// --- Owner: cafes ---
router.get("/owner/cafes", requireOwner, cafeController.listMyCafes);
router.post("/owner/cafes", requireOwner, cafeController.createCafe);
router.get("/owner/cafes/:id", requireOwner, cafeController.getMyCafe);
router.get("/owner/cafes/:id/analytics", requireOwner, analyticsController.getCafeAnalytics);
router.post("/owner/cafes/:id/queue/clear", requireOwner, queueController.clear);

// --- Owner: Spotify OAuth ---
router.get("/spotify/authorize", requireOwner, spotifyController.startAuth);
router.get("/spotify/callback", spotifyController.oauthCallback);

// --- Public (customer) ---
router.get("/cafes/:slug", customerLimiter, cafeController.getPublicCafe);
router.post("/cafes/:slug/session", customerLimiter, queueController.createSession);
router.get("/cafes/:slug/search", customerLimiter, spotifyController.search);
router.get("/cafes/:slug/queue", customerLimiter, queueController.getQueue);
router.post("/cafes/:slug/queue", customerLimiter, queueController.addTrack);
router.post("/cafes/:slug/vote", customerLimiter, queueController.vote);

module.exports = router;
