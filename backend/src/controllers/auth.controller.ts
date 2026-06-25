import { Request, Response } from "express";
import bcrypt from "bcrypt";
import * as OTPAuth from "otpauth";
import { getPool } from "../db/database";
import {
  issueAccessToken, issueRefreshToken, storeRefreshToken,
  rotateRefreshToken, revokeAllTokens
} from "../utils/jwt";
import { writeAuditLog } from "../utils/auditLog";
import { decrypt } from "../utils/encryption";
import { AppError } from "../middleware/errorHandler";
import { env } from "../config/env";

const COOKIE_OPTS = {
  httpOnly: true,
  secure: env.NODE_ENV === "production",
  sameSite: "strict" as const,
  path: "/api/v1/auth",
};

/** POST /api/v1/auth/login */
export async function login(req: Request, res: Response): Promise<void> {
  const { employee_id, password } = req.body;

  const { rows } = await getPool().query(
    `SELECT id, employee_id, name_encrypted, password_hash, role, department,
            is_active, is_mfa_enabled, failed_login_attempts, locked_until, mfa_secret
     FROM users WHERE employee_id = $1`,
    [employee_id]
  );

  const ip = req.ip;
  const ua = req.headers["user-agent"] ?? "";

  if (rows.length === 0) {
    await writeAuditLog({ action: "LOGIN_FAILED", ipAddress: ip, userAgent: ua,
      details: { employee_id, reason: "user_not_found" }, success: false });
    throw new AppError(401, "Invalid credentials");
  }

  const user = rows[0];

  // Account lock check
  if (user.locked_until && new Date(user.locked_until) > new Date()) {
    throw new AppError(403, "Account temporarily locked — too many failed attempts");
  }

  if (!user.is_active) throw new AppError(403, "Account disabled");

  const valid = await bcrypt.compare(password, user.password_hash);
  if (!valid) {
    const attempts = user.failed_login_attempts + 1;
    const lockUntil = attempts >= 5 ? new Date(Date.now() + 15 * 60 * 1000) : null;
    await getPool().query(
      `UPDATE users SET failed_login_attempts=$1, locked_until=$2 WHERE id=$3`,
      [attempts, lockUntil, user.id]
    );
    await writeAuditLog({ userId: user.id, action: "LOGIN_FAILED", ipAddress: ip, userAgent: ua,
      details: { attempts, reason: "wrong_password" }, success: false });
    throw new AppError(401, "Invalid credentials");
  }

  // Reset failed attempts
  await getPool().query(
    `UPDATE users SET failed_login_attempts=0, locked_until=NULL, last_login_at=NOW() WHERE id=$1`,
    [user.id]
  );

  // If MFA enabled return partial token — client must complete /auth/mfa-verify
  if (user.is_mfa_enabled) {
    const mfaToken = issueAccessToken({ sub: user.id, role: "mfa_pending", department: user.department });
    res.json({ mfa_required: true, mfa_token: mfaToken });
    return;
  }

  await finishLogin(user, ip, ua, res);
}

/** POST /api/v1/auth/mfa-verify */
export async function mfaVerify(req: Request, res: Response): Promise<void> {
  const { code } = req.body;
  const userId = req.user!.sub; // populated by authenticate() middleware
  const ip = req.ip;
  const ua = req.headers["user-agent"] ?? "";

  const { rows } = await getPool().query(
    `SELECT id, role, department, mfa_secret FROM users WHERE id=$1`, [userId]
  );
  if (rows.length === 0) throw new AppError(404, "User not found");

  const user = rows[0];
  if (!user.mfa_secret) throw new AppError(400, "MFA not configured");

  const secret = decrypt(user.mfa_secret);
  const totp = new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(secret), period: 30 });
  const delta = totp.validate({ token: code, window: 1 });

  if (delta === null) {
    await writeAuditLog({ userId, action: "MFA_FAILED", ipAddress: ip, userAgent: ua, success: false });
    throw new AppError(401, "Invalid MFA code");
  }

  await writeAuditLog({ userId, action: "MFA_SUCCESS", ipAddress: ip, userAgent: ua });
  await finishLogin(user, ip, ua, res);
}

/** POST /api/v1/auth/refresh */
export async function refresh(req: Request, res: Response): Promise<void> {
  const oldToken = req.cookies?.refresh_token || req.body.refresh_token;
  if (!oldToken) throw new AppError(401, "Refresh token required");

  const result = await rotateRefreshToken(oldToken);
  if (!result) throw new AppError(401, "Refresh token invalid or expired");

  setRefreshCookie(res, result.refreshToken);
  res.json({ access_token: result.accessToken });
}

/** POST /api/v1/auth/logout */
export async function logout(req: Request, res: Response): Promise<void> {
  const userId = req.user?.sub;
  if (userId) {
    await revokeAllTokens(userId);
    await writeAuditLog({ userId, action: "LOGOUT", ipAddress: req.ip, userAgent: req.headers["user-agent"] });
  }
  res.clearCookie("refresh_token", COOKIE_OPTS);
  res.clearCookie("access_token", { ...COOKIE_OPTS, path: "/" });
  res.json({ message: "Logged out successfully" });
}

// ── Helpers ───────────────────────────────────────────────────
async function finishLogin(
  user: any, ip: string, ua: string, res: Response
): Promise<void> {
  const accessToken = issueAccessToken({ sub: user.id, role: user.role, department: user.department });
  const { token: refreshToken, jti } = issueRefreshToken(user.id);
  await storeRefreshToken(user.id, refreshToken, jti, ua, ip);
  await writeAuditLog({ userId: user.id, action: "LOGIN", ipAddress: ip, userAgent: ua });

  setRefreshCookie(res, refreshToken);
  res.json({ access_token: accessToken, role: user.role, department: user.department });
}

function setRefreshCookie(res: Response, token: string): void {
  res.cookie("refresh_token", token, {
    ...COOKIE_OPTS,
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}
