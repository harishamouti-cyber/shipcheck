import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * Store credentials (an App Store Connect .p8 key and its IDs) are encrypted here,
 * on the server, before they reach the database. The key comes from the
 * STORE_CREDENTIALS_KEY env var (32 random bytes, base64) and never leaves the server.
 *
 * AES-256-GCM, bound to the organization: a ciphertext copied into another org's row
 * fails to decrypt.
 */

const VERSION = "v1";

export class CredentialsKeyError extends Error {}

export function credentialsKey(env: Record<string, string | undefined> = process.env): Buffer {
  const raw = env.STORE_CREDENTIALS_KEY;
  if (!raw) throw new CredentialsKeyError("STORE_CREDENTIALS_KEY is not set. Generate one with: openssl rand -base64 32");
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw new CredentialsKeyError("STORE_CREDENTIALS_KEY must be 32 bytes, base64-encoded (openssl rand -base64 32).");
  return key;
}

export function hasCredentialsKey(env: Record<string, string | undefined> = process.env): boolean {
  try {
    credentialsKey(env);
    return true;
  } catch {
    return false;
  }
}

const aad = (orgId: string) => Buffer.from(`shipcheck:store_connection:${orgId}`, "utf8");

export function encryptSecret(plaintext: string, orgId: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(aad(orgId));
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString("base64"), tag.toString("base64"), ct.toString("base64")].join(":");
}

export function decryptSecret(blob: string, orgId: string, key: Buffer): string {
  const [version, iv, tag, ct] = blob.split(":");
  if (version !== VERSION || !iv || !tag || !ct) throw new Error("Unrecognised credentials format");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64"));
  decipher.setAAD(aad(orgId));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(ct, "base64")), decipher.final()]).toString("utf8");
}
