const env = require("../config/env");
const prisma = require("../db/prisma");
const spotify = require("../services/spotifyService");
const { verifyToken, signToken } = require("../services/authService");

/**
 * Owner clicks "Connect Spotify" on the dashboard.
 * We accept `cafeId` as a query parameter and embed a short-lived state token.
 */
async function startAuth(req, res, next) {
  try {
    if (!env.spotify.clientId || !env.spotify.clientSecret) {
      return res.status(500).json({
        error:
          "Spotify credentials not configured. Set SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET in apps/backend/.env",
      });
    }
    const { cafeId } = req.query;
    if (!cafeId) return res.status(400).json({ error: "Missing cafeId" });
    const cafe = await prisma.cafe.findFirst({
      where: { id: cafeId, ownerId: req.ownerId },
    });
    if (!cafe) return res.status(404).json({ error: "Cafe not found" });

    // The owner JWT can't survive a full-page redirect through Spotify, so we
    // encode (ownerId, cafeId, returnTo) in a short-lived signed state token instead.
    // returnTo preserves the origin the owner started from (localhost vs LAN IP)
    // so we bounce them back to where their token lives in localStorage.
    const returnTo = env.webOrigin.includes(req.headers.origin)
      ? req.headers.origin
      : env.webOrigin[0];
    const state = signToken({ sub: req.ownerId, cafeId, returnTo, purpose: "spotify_oauth" });
    const url = spotify.buildAuthorizeUrl(state);
    res.json({ url });
  } catch (e) {
    next(e);
  }
}

/**
 * Spotify redirects the user's browser here after consent.
 * We exchange the code, persist tokens for the cafe, then bounce back to the web UI.
 */
async function oauthCallback(req, res, next) {
  try {
    const { code, state, error } = req.query;
    if (error) {
      // We don't have state yet, fall back to the canonical origin.
      return res.redirect(`${env.webOrigin[0]}/owner/dashboard?spotify=denied`);
    }
    if (!code || !state) return res.status(400).send("Missing code/state");

    let payload;
    try {
      payload = verifyToken(state);
    } catch {
      return res.status(400).send("Invalid state");
    }
    if (payload.purpose !== "spotify_oauth" || !payload.cafeId) {
      return res.status(400).send("Bad state");
    }

    const tokens = await spotify.exchangeCodeForTokens(code);
    const expiresAt = new Date(Date.now() + tokens.expires_in * 1000);
    let spotifyUserId = null;
    try {
      const me = await (async () => {
        const fakeCafe = {
          id: payload.cafeId,
          spotifyAccessToken: tokens.access_token,
          spotifyRefreshToken: tokens.refresh_token,
          spotifyTokenExpiresAt: expiresAt,
        };
        return spotify.getCurrentUser(fakeCafe);
      })();
      spotifyUserId = me.id;
    } catch (e) {
      console.warn("[spotify] could not fetch /me right after auth:", e.message);
    }

    await prisma.cafe.update({
      where: { id: payload.cafeId },
      data: {
        spotifyAccessToken: tokens.access_token,
        spotifyRefreshToken: tokens.refresh_token,
        spotifyTokenExpiresAt: expiresAt,
        spotifyUserId,
      },
    });

    // Send the owner back to the same origin they started from (set in startAuth),
    // but defensively require it to still be in our CORS allowlist.
    const returnTo = env.webOrigin.includes(payload.returnTo)
      ? payload.returnTo
      : env.webOrigin[0];
    res.redirect(`${returnTo}/owner/dashboard?spotify=connected&cafeId=${payload.cafeId}`);
  } catch (e) {
    next(e);
  }
}

/** Public: customers search via the cafe's Spotify token */
async function search(req, res, next) {
  try {
    const { slug } = req.params;
    const q = (req.query.q || "").toString().trim();
    if (!q) return res.json({ results: [] });

    const cafe = await prisma.cafe.findUnique({ where: { slug } });
    if (!cafe) return res.status(404).json({ error: "Cafe not found" });
    if (!cafe.spotifyAccessToken) {
      return res.status(400).json({ error: "This cafe hasn't connected Spotify yet." });
    }
    const results = await spotify.searchTracks(cafe, q);
    res.json({ results });
  } catch (e) {
    next(e);
  }
}

module.exports = { startAuth, oauthCallback, search };
