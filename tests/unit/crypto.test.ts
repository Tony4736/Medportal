// Unit tests for encryption and JWT — no DB required

process.env.AES_ENCRYPTION_KEY = "test_key_32_bytes_long_exactly!!";
process.env.JWT_ACCESS_SECRET  = "test_access_secret_must_be_32_chars!";
process.env.JWT_REFRESH_SECRET = "test_refresh_secret_must_be_32_chars";
process.env.JWT_ACCESS_EXPIRES = "15m";
process.env.JWT_REFRESH_EXPIRES = "7d";
process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgres://test:test@localhost:5432/test";
process.env.REDIS_URL = "redis://localhost:6379";
process.env.SMTP_HOST = "localhost";

import { encrypt, decrypt, encryptNullable, decryptNullable } from "../../backend/src/utils/encryption";
import { issueAccessToken, verifyAccessToken, issueRefreshToken } from "../../backend/src/utils/jwt";

// ── Encryption ────────────────────────────────────────────────
describe("AES-256-GCM encryption", () => {
  it("round-trips plaintext correctly", () => {
    const plain = "John Doe";
    const cipher = encrypt(plain);
    expect(decrypt(cipher)).toBe(plain);
  });

  it("produces different ciphertext each call (random IV)", () => {
    const a = encrypt("same");
    const b = encrypt("same");
    expect(a.equals(b)).toBe(false);
  });

  it("round-trips unicode and long strings", () => {
    const text = "Ñoño Martínez · DOB: 1990-03-14 · SSN: 123-45-6789";
    expect(decrypt(encrypt(text))).toBe(text);
  });

  it("encryptNullable returns null for null input", () => {
    expect(encryptNullable(null)).toBeNull();
    expect(encryptNullable(undefined)).toBeNull();
  });

  it("decryptNullable returns null for null input", () => {
    expect(decryptNullable(null)).toBeNull();
  });

  it("throws on tampered ciphertext", () => {
    const cipher = encrypt("sensitive");
    cipher[20] ^= 0xff; // corrupt auth tag
    expect(() => decrypt(cipher)).toThrow();
  });
});

// ── JWT ───────────────────────────────────────────────────────
describe("JWT utilities", () => {
  const payload = { sub: "user-uuid-123", role: "doctor", department: "ER" };

  it("issues and verifies access token", () => {
    const token = issueAccessToken(payload);
    const decoded = verifyAccessToken(token);
    expect(decoded.sub).toBe(payload.sub);
    expect(decoded.role).toBe(payload.role);
  });

  it("throws on tampered token", () => {
    const token = issueAccessToken(payload);
    const tampered = token.slice(0, -5) + "XXXXX";
    expect(() => verifyAccessToken(tampered)).toThrow();
  });

  it("issueRefreshToken returns token and jti", () => {
    const { token, jti } = issueRefreshToken("user-uuid-123");
    expect(token).toBeTruthy();
    expect(jti).toHaveLength(64); // 32 bytes hex
  });
});
