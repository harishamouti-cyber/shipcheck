import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { as, createUser, fixtureReports, freshDb, user, unlimited } from "./db";
import { checkAsc, connectAsc, keyHint, lookupAscApp, type StoreRpc } from "../lib/store/service";
import { sanitizeDataUse } from "../lib/store/declarations";
import { validateReport } from "../lib/report";
import type { FetchLike } from "../lib/store/asc";

/**
 * The connect / check / look-up flow end to end: real migrations in PGlite, a fake Apple,
 * and the real encryption. The decrypted key never reaches the database.
 */

let db: PGlite;
let owner: string, member: string;
let orgId: string;
const key = randomBytes(32);
const pem = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const creds = { issuerId: "57246542-96fe-1a63-e053-0824d011072a", keyId: "2X9R4HXF34", privateKey: pem };

const ARGS: Record<string, string[]> = {
  save_store_connection: ["p_org", "p_type", "p_label", "p_key_hint", "p_ciphertext"],
  store_connection_ciphertext: ["p_connection"],
  mark_store_connection: ["p_connection", "p_ok", "p_error"],
};
const rpcFor =
  (uid: string): StoreRpc =>
  async (fn, args) => {
    const names = ARGS[fn]!;
    try {
      const r = await as(db, user(uid), (tx) => tx.query<{ r: unknown }>(`select public.${fn}(${names.map((_, i) => `$${i + 1}`).join(", ")}) as r`, names.map((n) => args[n])));
      return { data: r.rows[0]?.r ?? null, error: null };
    } catch (e) {
      const err = e as { code?: string; message: string };
      return { data: null, error: { code: err.code, message: err.message } };
    }
  };

const appleApps = { data: [{ id: "1234567890", attributes: { name: "Northwind Receipts", bundleId: "com.northwind.receipts" } }] };
const apple =
  (status = 200, body: unknown = appleApps, calls: string[] = []): FetchLike =>
  async (url, init) => {
    calls.push(`${init.method} ${url}`);
    return { ok: status === 200, status, json: async () => body };
  };

beforeAll(async () => {
  db = await freshDb();
  owner = await createUser(db, "owner@n.test");
  member = await createUser(db, "member@n.test");
  orgId = (await as(db, user(owner), (tx) => tx.query<{ r: string }>("select public.create_organization('Northwind', 'northwind') as r"))).rows[0]!.r;
  await unlimited(db, orgId);
  await as(db, user(owner), (tx) => tx.query("select public.add_member($1, 'member@n.test', 'member')", [orgId]));
});

describe("connect an App Store Connect key", () => {
  it("rejects a malformed key before calling Apple or saving anything", async () => {
    const calls: string[] = [];
    const r = await connectAsc(orgId, { ...creds, keyId: "nope" }, { rpc: rpcFor(owner), fetch: apple(200, appleApps, calls), key });
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/Key ID/) });
    expect(calls).toEqual([]);
  });

  it("saves nothing when Apple refuses the key", async () => {
    const r = await connectAsc(orgId, creds, { rpc: rpcFor(owner), fetch: apple(401), key });
    expect(r.ok).toBe(false);
    expect((await db.query("select * from public.store_connections")).rows).toHaveLength(0);
  });

  it("members can't connect, even with a working key", async () => {
    const r = await connectAsc(orgId, creds, { rpc: rpcFor(member), fetch: apple(), key });
    expect(r).toEqual({ ok: false, error: "Only owners and admins can connect a store account." });
  });

  it("checks with one GET, then stores only ciphertext and a hint", async () => {
    const calls: string[] = [];
    const r = await connectAsc(orgId, { ...creds, keyId: ` ${creds.keyId} ` }, { rpc: rpcFor(owner), fetch: apple(200, appleApps, calls), key });
    expect(r.ok).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatch(/^GET https:\/\/api\.appstoreconnect\.apple\.com\/v1\/apps/);
    const conn = (await db.query<{ key_hint: string; status: string }>("select key_hint, status from public.store_connections")).rows[0]!;
    expect(conn).toEqual({ key_hint: "Key 2X9R…XF34", status: "connected" });
    const secret = (await db.query<{ ciphertext: string }>("select ciphertext from private.store_connection_secrets")).rows[0]!.ciphertext;
    expect(secret).toMatch(/^v1:/);
    expect(secret).not.toContain("PRIVATE KEY");
    expect(secret).not.toContain(creds.keyId);
    expect(secret).not.toContain(creds.issuerId);
  });
});

describe("use a saved key (read-only)", () => {
  const connId = async () => (await db.query<{ id: string }>("select id from public.store_connections")).rows[0]!.id;

  it("re-checks it and records Apple's answer", async () => {
    const id = await connId();
    expect((await checkAsc(id, orgId, { rpc: rpcFor(owner), fetch: apple(), key })).ok).toBe(true);
    const bad = await checkAsc(id, orgId, { rpc: rpcFor(owner), fetch: apple(401), key });
    expect(bad.ok).toBe(false);
    expect((await db.query<{ status: string }>("select status from public.store_connections")).rows[0]!.status).toBe("error");
    await checkAsc(id, orgId, { rpc: rpcFor(owner), fetch: apple(), key });
    expect((await db.query<{ status: string }>("select status from public.store_connections")).rows[0]!.status).toBe("connected");
  });

  it("a network failure doesn't mark the key broken", async () => {
    const id = await connId();
    const down: FetchLike = async () => {
      throw new TypeError("fetch failed");
    };
    expect((await checkAsc(id, orgId, { rpc: rpcFor(owner), fetch: down, key })).ok).toBe(false);
    expect((await db.query<{ status: string }>("select status from public.store_connections")).rows[0]!.status).toBe("connected");
  });

  it("members can't use it", async () => {
    const r = await lookupAscApp(await connId(), orgId, "com.northwind.receipts", { rpc: rpcFor(member), fetch: apple(), key });
    expect(r).toEqual({ ok: false, error: "Only owners and admins can use the App Store Connect key." });
  });

  it("finds an app and links to it in App Store Connect", async () => {
    const r = await lookupAscApp(await connId(), orgId, "com.northwind.receipts", { rpc: rpcFor(owner), fetch: apple(), key });
    expect(r).toEqual({ ok: true, value: { id: "1234567890", name: "Northwind Receipts", bundleId: "com.northwind.receipts", url: "https://appstoreconnect.apple.com/apps/1234567890" } });
  });

  it("explains a changed server key instead of crashing", async () => {
    const r = await checkAsc(await connId(), orgId, { rpc: rpcFor(owner), fetch: apple(), key: randomBytes(32) });
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/can't be decrypted/) });
  });

  it("hints never reveal more than the ends of the key ID", () => {
    expect(keyHint("ABCDEFGHIJ")).toBe("Key ABCD…GHIJ");
  });
});

describe("data use in uploaded reports", () => {
  it("real reports carry the build's data use and survive validation", () => {
    const android = fixtureReports()[1]!;
    expect(android.dataUse?.store).toBe("google_play");
    const v = validateReport(android);
    expect(v.ok && v.value.dataUse?.sources.length).toBeGreaterThan(0);
  });

  it("strips malformed or oversized entries from untrusted uploads", () => {
    const report = structuredClone(fixtureReports()[0]!) as unknown as Record<string, unknown>;
    report.dataUse = {
      store: "app_store",
      sources: [
        { kind: "sdk", name: "Ok SDK", dataTypes: ["DeviceID", "<script>"], evidence: { file: "Podfile.lock", line: 3 }, docs: "javascript:alert(1)" },
        { kind: "evil", name: "x", dataTypes: ["DeviceID"], evidence: {} },
        { kind: "sdk", name: "x".repeat(500), dataTypes: ["DeviceID"], evidence: {} },
      ],
    };
    const v = validateReport(report);
    expect(v.ok && v.value.dataUse).toEqual({
      store: "app_store",
      sources: [{ kind: "sdk", name: "Ok SDK", dataTypes: ["DeviceID"], evidence: { file: "Podfile.lock", line: 3, detail: undefined }, verified: false, docs: undefined }],
    });
    report.dataUse = "nonsense";
    const w = validateReport(report);
    expect(w.ok && "dataUse" in w.value).toBe(false);
    expect(sanitizeDataUse({ store: "elsewhere", sources: [] })).toBeNull();
  });
});
