import { createPrivateKey, sign, type KeyObject } from "node:crypto";

/**
 * Read-only App Store Connect API client.
 *
 * It can only send GET requests to api.appstoreconnect.apple.com: there is no code path
 * that writes to the store. Tokens are short-lived (5 minutes) ES256 JWTs signed with
 * the customer's own .p8 key.
 * Docs: https://developer.apple.com/documentation/appstoreconnectapi/generating-tokens-for-api-requests
 */

export const ASC_API = "https://api.appstoreconnect.apple.com";

export type AscCredentials = { issuerId: string; keyId: string; privateKey: string };
export type AscApp = { id: string; name: string; bundleId: string };
export type FetchLike = (url: string, init: { method: "GET"; headers: Record<string, string>; signal?: AbortSignal }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

export class AscError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Check what the user pasted before we encrypt and store it. Returns a plain-English problem, or null. */
export function validateCredentials(c: AscCredentials): string | null {
  if (!UUID.test(c.issuerId.trim())) return "The Issuer ID is a long code like 57246542-96fe-1a63-e053-0824d011072a, shown above the keys list in App Store Connect.";
  if (!/^[A-Z0-9]{10}$/.test(c.keyId.trim())) return "The Key ID is 10 letters and numbers, like 2X9R4HXF34.";
  const pem = c.privateKey.trim();
  if (!/^-----BEGIN PRIVATE KEY-----[\s\S]+-----END PRIVATE KEY-----$/.test(pem))
    return "Paste the whole .p8 file, including the -----BEGIN PRIVATE KEY----- and -----END PRIVATE KEY----- lines.";
  try {
    const key = createPrivateKey(pem);
    if (key.asymmetricKeyType !== "ec" || key.asymmetricKeyDetails?.namedCurve !== "prime256v1")
      return "That isn't an App Store Connect key. Download the .p8 file from Users and Access → Integrations → App Store Connect API.";
  } catch {
    return "That .p8 key couldn't be read. Paste the file's contents exactly as downloaded.";
  }
  if (c.privateKey.length > 4000) return "That key is too long to be an App Store Connect .p8 file.";
  return null;
}

const b64url = (b: Buffer | string) => Buffer.from(b).toString("base64url");

/** ES256 JWT for a team API key. Lifetime 5 minutes (Apple allows up to 20). */
export function makeToken(c: AscCredentials, now = Date.now()): string {
  const key: KeyObject = createPrivateKey(c.privateKey.trim());
  const iat = Math.floor(now / 1000);
  const header = { alg: "ES256", kid: c.keyId.trim(), typ: "JWT" };
  const payload = { iss: c.issuerId.trim(), iat, exp: iat + 300, aud: "appstoreconnect-v1" };
  const input = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
  const sig = sign("sha256", Buffer.from(input), { key, dsaEncoding: "ieee-p1363" });
  return `${input}.${b64url(sig)}`;
}

/** The only request this client can make. */
async function get(path: string, c: AscCredentials, fetchImpl: FetchLike): Promise<unknown> {
  if (!path.startsWith("/v1/")) throw new AscError("Unsupported App Store Connect path");
  let res;
  try {
    res = await fetchImpl(`${ASC_API}${path}`, {
      method: "GET",
      headers: { authorization: `Bearer ${makeToken(c)}`, accept: "application/json" },
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new AscError("We couldn't reach App Store Connect. Try again in a minute.");
  }
  if (res.status === 401) throw new AscError("Apple didn't accept this key. Check the Issuer ID and Key ID match the .p8 file, and that the key hasn't been revoked.", 401);
  if (res.status === 403) throw new AscError("This key's role can't read apps. Create a key with the Developer or App Manager role.", 403);
  if (res.status === 429) throw new AscError("App Store Connect is rate-limiting this key. Try again in a few minutes.", 429);
  if (!res.ok) throw new AscError(`App Store Connect returned an error (${res.status}). Try again later.`, res.status);
  return res.json();
}

type AppsResponse = { data?: { id?: unknown; attributes?: { name?: unknown; bundleId?: unknown } }[] };

function toApps(body: unknown): AscApp[] {
  const data = (body as AppsResponse)?.data;
  if (!Array.isArray(data)) return [];
  return data
    .map((d) => ({ id: String(d.id ?? ""), name: String(d.attributes?.name ?? ""), bundleId: String(d.attributes?.bundleId ?? "") }))
    .filter((a) => a.id && a.bundleId);
}

/** Verify the key works by listing (up to 200) apps it can see. GET /v1/apps */
export async function listApps(c: AscCredentials, fetchImpl: FetchLike): Promise<AscApp[]> {
  return toApps(await get("/v1/apps?fields[apps]=name,bundleId&limit=200", c, fetchImpl));
}

/** Find one app by bundle ID. GET /v1/apps?filter[bundleId]=… */
export async function findApp(c: AscCredentials, bundleId: string, fetchImpl: FetchLike): Promise<AscApp | null> {
  if (!/^[A-Za-z0-9.-]{1,255}$/.test(bundleId)) return null;
  const apps = toApps(await get(`/v1/apps?filter[bundleId]=${encodeURIComponent(bundleId)}&fields[apps]=name,bundleId&limit=5`, c, fetchImpl));
  return apps.find((a) => a.bundleId === bundleId) ?? null;
}
