import { createHmac, timingSafeEqual } from "node:crypto";

const TOLERANCE_S = 5 * 60;

/**
 * Standard Webhooks signature check (HMAC-SHA256 over "id.timestamp.body").
 * Polar secrets made since 8 Sep 2026 are base64 after "whsec_"; older ones use the UTF-8 text. Both are tried.
 */
export function verifyWebhook(body: string, headers: Headers, secret: string, now = Date.now()): { ok: true; id: string; at: Date } | { ok: false; error: string } {
  const id = headers.get("webhook-id") ?? "";
  const ts = headers.get("webhook-timestamp") ?? "";
  const sigs = headers.get("webhook-signature") ?? "";
  if (!id || id.length > 200 || !/^\d{9,12}$/.test(ts) || !sigs) return { ok: false, error: "missing headers" };
  if (Math.abs(now / 1000 - Number(ts)) > TOLERANCE_S) return { ok: false, error: "too old" };
  if (secret.length < 16) return { ok: false, error: "no secret" };
  const keys = [Buffer.from(secret.replace(/^whsec_/, ""), "base64"), Buffer.from(secret, "utf8")].filter((k) => k.length >= 16);
  const given = sigs.split(/\s+/).filter((s) => s.startsWith("v1,")).map((s) => Buffer.from(s.slice(3), "base64"));
  for (const key of keys) {
    const want = createHmac("sha256", key).update(`${id}.${ts}.${body}`).digest();
    if (given.some((g) => g.length === want.length && timingSafeEqual(g, want))) return { ok: true, id, at: new Date(Number(ts) * 1000) };
  }
  return { ok: false, error: "bad signature" };
}
