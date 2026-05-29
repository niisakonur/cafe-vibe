require("dotenv").config();

const required = (key) => {
  const v = process.env[key];
  if (!v) {
    throw new Error(`Missing required env var: ${key}. Copy .env.example to .env and fill it in.`);
  }
  return v;
};

const optional = (key, fallback) => process.env[key] || fallback;

module.exports = {
  port: parseInt(optional("PORT", "4000"), 10),
  nodeEnv: optional("NODE_ENV", "development"),
  // Comma-separated list — e.g. "http://localhost:3000,http://192.168.1.180:3000"
  // for phone testing on the same LAN.
  webOrigin: optional("WEB_ORIGIN", "http://localhost:3000")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),

  databaseUrl: required("DATABASE_URL"),
  redisUrl: required("REDIS_URL"),

  jwtSecret: required("JWT_SECRET"),
  jwtExpiresIn: optional("JWT_EXPIRES_IN", "7d"),

  spotify: {
    clientId: optional("SPOTIFY_CLIENT_ID", ""),
    clientSecret: optional("SPOTIFY_CLIENT_SECRET", ""),
    redirectUri: optional("SPOTIFY_REDIRECT_URI", "http://localhost:4000/api/spotify/callback"),
    scopes: [
      "user-read-private",
      "user-read-email",
      "user-read-playback-state",
      "user-modify-playback-state",
      "user-read-currently-playing",
      "streaming",
    ].join(" "),
  },

  queueFeeder: {
    intervalMs: parseInt(optional("QUEUE_FEEDER_INTERVAL_MS", "10000"), 10),
    pushThresholdSec: parseInt(optional("QUEUE_FEEDER_PUSH_THRESHOLD_SEC", "20"), 10),
  },
};
