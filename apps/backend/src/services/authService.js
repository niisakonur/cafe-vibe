const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const env = require("../config/env");
const prisma = require("../db/prisma");

const SALT_ROUNDS = 10;

async function registerOwner({ email, password, displayName }) {
  const existing = await prisma.cafeOwner.findUnique({ where: { email } });
  if (existing) {
    const e = new Error("Email already registered");
    e.status = 409;
    throw e;
  }
  const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);
  const owner = await prisma.cafeOwner.create({
    data: { email, passwordHash, displayName: displayName || null },
  });
  return { owner: sanitize(owner), token: signOwnerToken(owner) };
}

async function loginOwner({ email, password }) {
  const owner = await prisma.cafeOwner.findUnique({ where: { email } });
  if (!owner) {
    const e = new Error("Invalid credentials");
    e.status = 401;
    throw e;
  }
  const ok = await bcrypt.compare(password, owner.passwordHash);
  if (!ok) {
    const e = new Error("Invalid credentials");
    e.status = 401;
    throw e;
  }
  return { owner: sanitize(owner), token: signOwnerToken(owner) };
}

function signOwnerToken(owner) {
  return signToken({ sub: owner.id, email: owner.email });
}

/** Sign an arbitrary payload. Used both for owner JWTs and OAuth state tokens. */
function signToken(payload) {
  return jwt.sign(payload, env.jwtSecret, { expiresIn: env.jwtExpiresIn });
}

function verifyToken(token) {
  return jwt.verify(token, env.jwtSecret);
}

function sanitize(owner) {
  if (!owner) return null;
  const { passwordHash, ...rest } = owner;
  return rest;
}

module.exports = { registerOwner, loginOwner, signToken, verifyToken, sanitize };
