import jwt, { SignOptions } from "jsonwebtoken";
import { createHash, randomBytes } from "crypto";
import { env } from "../config/env";
import { getPool } from "../db/database";

export interface AccessTokenPayload {
  sub: string;       // user UUID
  role: string;
  department: string;
  iat?: number;
  exp?: number;
}

export interface RefreshTokenPayload {
  sub: string;
  jti: string;       // refresh token UUID for rotation
}

// ── Issue ─────────────────────────────────────────────────────
export function issueAccessToken(payload: Omit<AccessTokenPayload, "iat" | "exp">): string {
  return jwt.sign(payload, env.JWT_ACCESS_SECRET, {
    expiresIn: env.JWT_ACCESS_EXPIRES,
    algorithm: "HS256",
  } as SignOptions);
}

export function issueRefreshToken(userId: string): { token: string; jti: string } {
  const jti = randomBytes(32).toString("hex");
  const token = jwt.sign({ sub: userId, jti }, env.JWT_REFRESH_SECRET, {
    expiresIn: env.JWT_REFRESH_EXPIRES,
    algorithm: "HS256",
  } as SignOptions);
  return { token, jti };
}

// ── Verify ────────────────────────────────────────────────────
export function verifyAccessToken(token: string): AccessTokenPayload {
  return jwt.verify(token, env.JWT_ACCESS_SECRET) as AccessTokenPayload;
}

export function verifyRefreshToken(token: string): RefreshTokenPayload {
  return jwt.verify(token, env.JWT_REFRESH_SECRET) as RefreshTokenPayload;
}

// ── Persist refresh token (hashed) ───────────────────────────
export async function storeRefreshToken(
  userId: string,
  token: string,
  jti: string,
  userAgent: string,
  ipAddress: string
): Promise<void> {
  const hash = createHash("sha256").update(token).digest("hex");
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days

  await getPool().query(
    `INSERT INTO refresh_tokens (user_id, token_hash, expires_at, user_agent, ip_address)
     VALUES ($1, $2, $3, $4, $5)`,
    [userId, hash, expiresAt, userAgent, ipAddress]
  );
}

/** Rotate: revoke old token, issue new one. Returns null if invalid/expired. */
export async function rotateRefreshToken(
  oldToken: string
): Promise<{ accessToken: string; refreshToken: string } | null> {
  let payload: RefreshTokenPayload;
  try {
    payload = verifyRefreshToken(oldToken);
  } catch {
    return null;
  }

  const hash = createHash("sha256").update(oldToken).digest("hex");
  const pool = getPool();

  const { rows } = await pool.query(
    `UPDATE refresh_tokens
     SET revoked = TRUE, revoked_at = NOW()
     WHERE token_hash = $1 AND revoked = FALSE AND expires_at > NOW()
     RETURNING user_id`,
    [hash]
  );

  if (rows.length === 0) return null; // token reuse detected or expired

  // Fetch user details for new access token
  const { rows: users } = await pool.query(
    `SELECT id, role, department FROM users WHERE id = $1 AND is_active = TRUE`,
    [rows[0].user_id]
  );
  if (users.length === 0) return null;

  const user = users[0];
  const accessToken = issueAccessToken({ sub: user.id, role: user.role, department: user.department });
  const { token: refreshToken, jti } = issueRefreshToken(user.id);
  await storeRefreshToken(user.id, refreshToken, jti, "", "");

  return { accessToken, refreshToken };
}

/** Revoke all refresh tokens for a user (full logout). */
export async function revokeAllTokens(userId: string): Promise<void> {
  await getPool().query(
    `UPDATE refresh_tokens SET revoked = TRUE, revoked_at = NOW()
     WHERE user_id = $1 AND revoked = FALSE`,
    [userId]
  );
}
