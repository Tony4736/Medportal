import { createCipheriv, createDecipheriv, randomBytes } from "crypto";
import { env } from "../config/env";

const ALGORITHM = "aes-256-gcm";
const KEY = Buffer.from(env.AES_ENCRYPTION_KEY, "utf8").slice(0, 32); // ensure 32 bytes
const IV_LENGTH = 16;
const TAG_LENGTH = 16;

/**
 * Encrypts a plaintext string using AES-256-GCM.
 * Returns a Buffer: [IV (16 bytes) | AuthTag (16 bytes) | Ciphertext]
 * Store this directly in a PostgreSQL BYTEA column.
 */
export function encrypt(plaintext: string): Buffer {
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, KEY, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]);
}

/**
 * Decrypts a BYTEA buffer produced by encrypt().
 */
export function decrypt(cipherBuffer: Buffer): string {
  const iv = cipherBuffer.subarray(0, IV_LENGTH);
  const tag = cipherBuffer.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH);
  const ciphertext = cipherBuffer.subarray(IV_LENGTH + TAG_LENGTH);
  const decipher = createDecipheriv(ALGORITHM, KEY, iv);
  decipher.setAuthTag(tag);
  return decipher.update(ciphertext) + decipher.final("utf8");
}

/** Convenience: encrypt possibly-null value */
export function encryptNullable(value: string | null | undefined): Buffer | null {
  return value != null ? encrypt(value) : null;
}

/** Convenience: decrypt possibly-null BYTEA */
export function decryptNullable(buf: Buffer | null | undefined): string | null {
  return buf != null ? decrypt(buf) : null;
}
