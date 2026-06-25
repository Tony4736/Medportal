import rateLimit from "express-rate-limit";
import { Request, Response } from "express";

const rateLimitHandler = (_req: Request, res: Response) => {
  res.status(429).json({ error: "Too many requests — please try again later" });
};

/** General API: 200 req / 15 min per IP */
export const globalRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler,
});

/** Auth endpoints: 10 req / 15 min per IP (brute-force protection) */
export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler,
});

/** Export endpoints: 20 req / hour */
export const exportRateLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 20,
  handler: rateLimitHandler,
});
