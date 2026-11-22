import { createHash, randomBytes } from "node:crypto";

export const TOKEN_PREFIX = "sc_";

/** A new API token. `token` is shown to the user once; only `hash` is stored. */
export function generateToken(): { token: string; hash: string; prefix: string } {
  const token = TOKEN_PREFIX + randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token), prefix: token.slice(0, 10) };
}

/** Must match `encode(sha256(convert_to(token, 'UTF8')), 'hex')` in the database. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function looksLikeToken(value: string): boolean {
  return /^sc_[A-Za-z0-9_-]{43}$/.test(value);
}
