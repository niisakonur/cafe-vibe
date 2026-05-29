const { z } = require("zod");
const QRCode = require("qrcode");
const prisma = require("../db/prisma");
const env = require("../config/env");
const { slugify, randomSuffix } = require("../utils/slug");

const createCafeSchema = z.object({
  name: z.string().min(1).max(80),
  description: z.string().max(280).optional(),
});

/** Owner: list my cafes */
async function listMyCafes(req, res, next) {
  try {
    const cafes = await prisma.cafe.findMany({
      where: { ownerId: req.ownerId },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        name: true,
        slug: true,
        description: true,
        spotifyUserId: true,
        spotifyTokenExpiresAt: true,
        createdAt: true,
      },
    });
    res.json({ cafes });
  } catch (e) {
    next(e);
  }
}

/** Owner: create a new cafe */
async function createCafe(req, res, next) {
  try {
    const body = createCafeSchema.parse(req.body);
    let slug = slugify(body.name);
    // Ensure unique slug
    while (await prisma.cafe.findUnique({ where: { slug } })) {
      slug = `${slugify(body.name)}-${randomSuffix(4)}`;
    }
    const cafe = await prisma.cafe.create({
      data: {
        name: body.name,
        slug,
        description: body.description || null,
        ownerId: req.ownerId,
      },
    });
    res.status(201).json({ cafe });
  } catch (e) {
    if (e.name === "ZodError") {
      return res.status(400).json({ error: "Validation failed", details: e.errors });
    }
    next(e);
  }
}

/** Owner: get one of my cafes with QR code data URL */
async function getMyCafe(req, res, next) {
  try {
    const cafe = await prisma.cafe.findFirst({
      where: { id: req.params.id, ownerId: req.ownerId },
    });
    if (!cafe) return res.status(404).json({ error: "Cafe not found" });
    const customerUrl = `${env.webOrigin[0]}/c/${cafe.slug}`;
    const qrDataUrl = await QRCode.toDataURL(customerUrl, {
      errorCorrectionLevel: "M",
      margin: 2,
      scale: 8,
    });
    res.json({
      cafe: {
        id: cafe.id,
        name: cafe.name,
        slug: cafe.slug,
        description: cafe.description,
        spotifyConnected: !!cafe.spotifyAccessToken,
        spotifyUserId: cafe.spotifyUserId,
        customerUrl,
        qrDataUrl,
      },
    });
  } catch (e) {
    next(e);
  }
}

/** Public: get a cafe by slug (for customers who scanned the QR) */
async function getPublicCafe(req, res, next) {
  try {
    const cafe = await prisma.cafe.findUnique({ where: { slug: req.params.slug } });
    if (!cafe) return res.status(404).json({ error: "Cafe not found" });
    res.json({
      cafe: {
        id: cafe.id,
        name: cafe.name,
        slug: cafe.slug,
        description: cafe.description,
        spotifyConnected: !!cafe.spotifyAccessToken,
      },
    });
  } catch (e) {
    next(e);
  }
}

module.exports = { listMyCafes, createCafe, getMyCafe, getPublicCafe };
