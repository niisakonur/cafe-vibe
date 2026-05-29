const axios = require("axios");
const env = require("../config/env");
const prisma = require("../db/prisma");

const TOKEN_URL = "https://accounts.spotify.com/api/token";
const API_BASE = "https://api.spotify.com/v1";

/**
 * Build the URL to redirect a cafe owner to in order to start Spotify OAuth.
 * `state` is a signed token we verify on the callback (we'll pass the cafe id).
 */
function buildAuthorizeUrl(state) {
  const params = new URLSearchParams({
    response_type: "code",
    client_id: env.spotify.clientId,
    scope: env.spotify.scopes,
    redirect_uri: env.spotify.redirectUri,
    state,
    show_dialog: "true",
  });
  return `https://accounts.spotify.com/authorize?${params.toString()}`;
}

/**
 * Exchange an OAuth `code` for an access + refresh token.
 */
async function exchangeCodeForTokens(code) {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: env.spotify.redirectUri,
  });
  const auth = Buffer.from(`${env.spotify.clientId}:${env.spotify.clientSecret}`).toString("base64");
  const { data } = await axios.post(TOKEN_URL, body.toString(), {
    headers: {
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
  });
  return data; // { access_token, refresh_token, expires_in, scope, token_type }
}

async function refreshAccessToken(refreshToken) {
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: refreshToken,
  });
  const auth = Buffer.from(`${env.spotify.clientId}:${env.spotify.clientSecret}`).toString("base64");
  const { data } = await axios.post(TOKEN_URL, body.toString(), {
    headers: {
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
  });
  return data; // { access_token, expires_in, scope, token_type, [refresh_token]? }
}

/**
 * Return a valid access token for the cafe, refreshing if it's within 60s of expiry.
 * Persists the refreshed token back to the DB.
 */
async function getValidAccessToken(cafe) {
  if (!cafe.spotifyAccessToken || !cafe.spotifyRefreshToken) {
    throw new Error("Cafe has not connected Spotify yet.");
  }
  const expiresAt = cafe.spotifyTokenExpiresAt ? new Date(cafe.spotifyTokenExpiresAt).getTime() : 0;
  const needsRefresh = Date.now() > expiresAt - 60_000;
  if (!needsRefresh) return cafe.spotifyAccessToken;

  const refreshed = await refreshAccessToken(cafe.spotifyRefreshToken);
  const updates = {
    spotifyAccessToken: refreshed.access_token,
    spotifyTokenExpiresAt: new Date(Date.now() + refreshed.expires_in * 1000),
  };
  if (refreshed.refresh_token) updates.spotifyRefreshToken = refreshed.refresh_token;
  await prisma.cafe.update({ where: { id: cafe.id }, data: updates });
  Object.assign(cafe, updates);
  return refreshed.access_token;
}

async function api(cafe, method, path, { params, data } = {}) {
  const token = await getValidAccessToken(cafe);
  const url = `${API_BASE}${path}`;
  const res = await axios({
    method,
    url,
    params,
    data,
    headers: { Authorization: `Bearer ${token}` },
    validateStatus: () => true,
  });
  if (res.status >= 400) {
    const err = new Error(
      `Spotify ${method.toUpperCase()} ${path} failed: ${res.status} ${JSON.stringify(res.data)}`
    );
    err.status = res.status;
    err.spotifyBody = res.data;
    throw err;
  }
  return res.data;
}

async function getCurrentUser(cafe) {
  return api(cafe, "get", "/me");
}

async function searchTracks(cafe, q) {
  // NOTE: Spotify rejects an explicit `limit` parameter for development-mode apps
  // since Nov 2024 with "Invalid limit". Use the API default (5 results).
  const data = await api(cafe, "get", "/search", { params: { q, type: "track" } });
  return (data.tracks?.items || []).map((t) => ({
    uri: t.uri,
    name: t.name,
    artist: t.artists.map((a) => a.name).join(", "),
    albumArt: t.album?.images?.[0]?.url || null,
    durationMs: t.duration_ms,
  }));
}

/**
 * Returns null if nothing is playing, otherwise:
 *   { isPlaying, progressMs, durationMs, msRemaining, track: { uri, name, artist, albumArt } }
 */
async function getCurrentlyPlaying(cafe) {
  const token = await getValidAccessToken(cafe);
  const res = await axios.get(`${API_BASE}/me/player/currently-playing`, {
    headers: { Authorization: `Bearer ${token}` },
    validateStatus: () => true,
  });
  if (res.status === 204 || !res.data || !res.data.item) return null;
  const item = res.data.item;
  const durationMs = item.duration_ms;
  const progressMs = res.data.progress_ms || 0;
  return {
    isPlaying: !!res.data.is_playing,
    progressMs,
    durationMs,
    msRemaining: Math.max(0, durationMs - progressMs),
    track: {
      uri: item.uri,
      name: item.name,
      artist: (item.artists || []).map((a) => a.name).join(", "),
      albumArt: item.album?.images?.[0]?.url || null,
      durationMs,
    },
  };
}

/**
 * Add a track URI to Spotify's playback queue on whatever device is active.
 * Requires user-modify-playback-state scope AND an active device (Premium only).
 */
async function addToSpotifyQueue(cafe, trackUri) {
  return api(cafe, "post", "/me/player/queue", { params: { uri: trackUri } });
}

module.exports = {
  buildAuthorizeUrl,
  exchangeCodeForTokens,
  getValidAccessToken,
  getCurrentUser,
  searchTracks,
  getCurrentlyPlaying,
  addToSpotifyQueue,
};
