const prisma = require("../db/prisma");

/**
 * Returns 14-day history aggregates for a cafe the owner owns:
 *  - totalPlays
 *  - topTracks (most-played, top 10)
 *  - topArtists (most-played artist names, top 10)
 *  - playsByHour (24-bucket distribution)
 */
async function getCafeAnalytics(req, res, next) {
  try {
    const cafe = await prisma.cafe.findFirst({
      where: { id: req.params.id, ownerId: req.ownerId },
    });
    if (!cafe) return res.status(404).json({ error: "Cafe not found" });

    const since = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
    const logs = await prisma.historyLog.findMany({
      where: { cafeId: cafe.id, playedAt: { gte: since } },
      orderBy: { playedAt: "desc" },
    });

    const trackCount = new Map();
    const artistCount = new Map();
    const hourBuckets = new Array(24).fill(0);

    for (const l of logs) {
      const tKey = `${l.trackUri}|${l.trackName}|${l.artist}|${l.albumArt || ""}`;
      trackCount.set(tKey, (trackCount.get(tKey) || 0) + 1);
      for (const a of l.artist.split(",").map((s) => s.trim()).filter(Boolean)) {
        artistCount.set(a, (artistCount.get(a) || 0) + 1);
      }
      hourBuckets[new Date(l.playedAt).getHours()] += 1;
    }

    const topTracks = [...trackCount.entries()]
      .map(([key, count]) => {
        const [uri, name, artist, albumArt] = key.split("|");
        return { uri, name, artist, albumArt: albumArt || null, count };
      })
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);

    const topArtists = [...artistCount.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);

    res.json({
      windowDays: 14,
      totalPlays: logs.length,
      topTracks,
      topArtists,
      playsByHour: hourBuckets,
    });
  } catch (e) {
    next(e);
  }
}

module.exports = { getCafeAnalytics };
