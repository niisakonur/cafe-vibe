const { z } = require("zod");
const { registerOwner, loginOwner } = require("../services/authService");

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(128),
  displayName: z.string().min(1).max(80).optional(),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

async function register(req, res, next) {
  try {
    const body = registerSchema.parse(req.body);
    const result = await registerOwner(body);
    res.status(201).json(result);
  } catch (e) {
    if (e.name === "ZodError") {
      return res.status(400).json({ error: "Validation failed", details: e.errors });
    }
    next(e);
  }
}

async function login(req, res, next) {
  try {
    const body = loginSchema.parse(req.body);
    const result = await loginOwner(body);
    res.json(result);
  } catch (e) {
    if (e.name === "ZodError") {
      return res.status(400).json({ error: "Validation failed", details: e.errors });
    }
    next(e);
  }
}

module.exports = { register, login };
