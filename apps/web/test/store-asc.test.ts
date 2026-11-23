import { describe, expect, it } from "vitest";
import { createPublicKey, generateKeyPairSync, randomBytes, verify } from "node:crypto";
import { credentialsKey, decryptSecret, encryptSecret, hasCredentialsKey } from "../lib/store/crypto";
import { AscError, findApp, listApps, makeToken, validateCredentials, type FetchLike } from "../lib/store/asc";

const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const creds = { issuerId: "57246542-96fe-1a63-e053-0824d011072a", keyId: "2X9R4HXF34", privateKey: pem };

type Call = { url: string; method: string; headers: Record<string, string> };
function fakeApple(status: number, body: unknown, calls: Call[] = []): FetchLike {
  return async (url, init) => {
    calls.push({ url, method: init.method, headers: init.headers });
    return { ok: status >= 200 && status < 300, status, json: async () => body };
  };
}

describe("credential encryption", () => {
  const key = randomBytes(32);

  it("round-trips, and the stored text doesn't contain the key", () => {
    const secret = JSON.stringify(creds);
    const blob = encryptSecret(secret, "org-a", key);
    expect(blob).toMatch(/^v1:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$/);
    expect(blob).not.toContain("PRIVATE KEY");
    expect(blob).not.toContain(creds.keyId);
    expect(decryptSecret(blob, "org-a", key)).toBe(secret);
    expect(encryptSecret(secret, "org-a", key)).not.toBe(blob); // fresh IV every time
  });

  it("fails for another org, a wrong key, or a tampered ciphertext", () => {
    const blob = encryptSecret("hello", "org-a", key);
    expect(() => decryptSecret(blob, "org-b", key)).toThrow();
    expect(() => decryptSecret(blob, "org-a", randomBytes(32))).toThrow();
    const parts = blob.split(":");
    parts[3] = Buffer.from("hellO").toString("base64");
    expect(() => decryptSecret(parts.join(":"), "org-a", key)).toThrow();
  });

  it("reads the key from STORE_CREDENTIALS_KEY and explains a missing or short one", () => {
    expect(credentialsKey({ STORE_CREDENTIALS_KEY: key.toString("base64") })).toEqual(key);
    expect(() => credentialsKey({})).toThrow(/openssl rand -base64 32/);
    expect(() => credentialsKey({ STORE_CREDENTIALS_KEY: randomBytes(16).toString("base64") })).toThrow(/32 bytes/);
    expect(hasCredentialsKey({})).toBe(false);
  });
});

describe("App Store Connect key checks", () => {
  it("accepts a real-shaped team key", () => {
    expect(validateCredentials(creds)).toBeNull();
  });

  it("explains each mistake in plain English", () => {
    expect(validateCredentials({ ...creds, issuerId: "abc" })).toMatch(/Issuer ID/);
    expect(validateCredentials({ ...creds, keyId: "short" })).toMatch(/Key ID/);
    expect(validateCredentials({ ...creds, privateKey: "MIGTAgEAMBMGByqGSM49" })).toMatch(/BEGIN PRIVATE KEY/);
    const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    expect(validateCredentials({ ...creds, privateKey: rsa })).toMatch(/isn't an App Store Connect key/);
    expect(validateCredentials({ ...creds, privateKey: "-----BEGIN PRIVATE KEY-----\nnot base64!!\n-----END PRIVATE KEY-----" })).toMatch(/couldn't be read/);
  });

  it("signs an ES256 token Apple can verify, valid for 5 minutes", () => {
    const now = Date.UTC(2026, 10, 23, 12, 0, 0);
    const token = makeToken(creds, now);
    const [h, p, s] = token.split(".");
    expect(JSON.parse(Buffer.from(h!, "base64url").toString())).toEqual({ alg: "ES256", kid: "2X9R4HXF34", typ: "JWT" });
    const payload = JSON.parse(Buffer.from(p!, "base64url").toString());
    expect(payload).toEqual({ iss: creds.issuerId, iat: now / 1000, exp: now / 1000 + 300, aud: "appstoreconnect-v1" });
    const ok = verify("sha256", Buffer.from(`${h}.${p}`), { key: createPublicKey(privateKey), dsaEncoding: "ieee-p1363" }, Buffer.from(s!, "base64url"));
    expect(ok).toBe(true);
  });
});

describe("read-only App Store Connect calls (fake Apple)", () => {
  const apps = {
    data: [
      { type: "apps", id: "1234567890", attributes: { name: "Northwind Receipts", bundleId: "com.northwind.receipts" } },
      { type: "apps", id: "222", attributes: { name: "Other", bundleId: "com.northwind.other" } },
    ],
  };

  it("lists apps with a GET to api.appstoreconnect.apple.com and a bearer token", async () => {
    const calls: Call[] = [];
    const list = await listApps(creds, fakeApple(200, apps, calls));
    expect(list).toEqual([
      { id: "1234567890", name: "Northwind Receipts", bundleId: "com.northwind.receipts" },
      { id: "222", name: "Other", bundleId: "com.northwind.other" },
    ]);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.method).toBe("GET");
    expect(calls[0]!.url).toMatch(/^https:\/\/api\.appstoreconnect\.apple\.com\/v1\/apps\?/);
    expect(calls[0]!.headers.authorization).toMatch(/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/);
  });

  it("finds one app by bundle ID, filtering on Apple's side", async () => {
    const calls: Call[] = [];
    const app = await findApp(creds, "com.northwind.receipts", fakeApple(200, { data: [apps.data[0]] }, calls));
    expect(app?.id).toBe("1234567890");
    expect(calls[0]!.url).toContain("filter[bundleId]=com.northwind.receipts");
    expect(await findApp(creds, "com.missing.app", fakeApple(200, { data: [] }))).toBeNull();
    // Bundle IDs are validated before they go into a URL.
    expect(await findApp(creds, "x&filter[id]=1", fakeApple(200, apps))).toBeNull();
  });

  it("turns Apple's errors into plain English", async () => {
    await expect(listApps(creds, fakeApple(401, {}))).rejects.toThrow(/didn't accept this key/);
    await expect(listApps(creds, fakeApple(403, {}))).rejects.toThrow(/role/);
    await expect(listApps(creds, fakeApple(429, {}))).rejects.toThrow(/rate-limiting/);
    await expect(listApps(creds, fakeApple(500, {}))).rejects.toBeInstanceOf(AscError);
    await expect(
      listApps(creds, async () => {
        throw new TypeError("fetch failed");
      }),
    ).rejects.toThrow(/couldn't reach App Store Connect/);
  });

  it("tolerates odd response shapes", async () => {
    expect(await listApps(creds, fakeApple(200, { data: "nope" }))).toEqual([]);
    expect(await listApps(creds, fakeApple(200, { data: [{ id: 1 }] }))).toEqual([]);
  });
});
