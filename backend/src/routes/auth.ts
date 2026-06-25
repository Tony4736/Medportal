import { Router } from "express";
import { authenticate } from "../middleware/auth";
import { authRateLimiter } from "../middleware/rateLimiter";
import { login, mfaVerify, refresh, logout } from "../controllers/auth.controller";
import { body } from "express-validator";
import { validate } from "../middleware/validate";

const router = Router();

/**
 * @openapi
 * /auth/login:
 *   post:
 *     tags: [Auth]
 *     summary: Authenticate with employee ID and password
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [employee_id, password]
 *             properties:
 *               employee_id: { type: string, example: "DR-04821" }
 *               password:    { type: string, format: password }
 *     responses:
 *       200:
 *         description: Returns access token or mfa_required flag
 *       401:
 *         description: Invalid credentials
 *       429:
 *         description: Rate limited
 */
router.post(
  "/login",
  authRateLimiter,
  [
    body("employee_id").trim().notEmpty().withMessage("employee_id required"),
    body("password").notEmpty().withMessage("password required"),
  ],
  validate,
  login
);

/**
 * @openapi
 * /auth/mfa-verify:
 *   post:
 *     tags: [Auth]
 *     summary: Complete MFA challenge with TOTP code
 */
router.post(
  "/mfa-verify",
  authRateLimiter,
  authenticate,
  [body("code").isLength({ min: 6, max: 6 }).withMessage("6-digit TOTP code required")],
  validate,
  mfaVerify
);

/**
 * @openapi
 * /auth/refresh:
 *   post:
 *     tags: [Auth]
 *     summary: Rotate refresh token, issue new access token
 */
router.post("/refresh", refresh);

/**
 * @openapi
 * /auth/logout:
 *   post:
 *     tags: [Auth]
 *     summary: Revoke all tokens and clear session
 */
router.post("/logout", authenticate, logout);

export default router;
