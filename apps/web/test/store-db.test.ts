import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { anon, as, createUser, freshDb, rejects, user, unlimited } from "./db";

/**
 * Phase 6: store connections and declarations, enforced in Postgres.
 * The App Store Connect key is stored only as ciphertext, in a private table that no API role
 * can read; only owners and admins can connect, use or disconnect it.
 */

let db: PGlite;
let alice: string, bob: string, carol: string, dave: string;
let orgA: string, orgB: string;
let appA: string, appB: string;
let connA: string;
const CT = "v1:aXZpdml2aXZpdml2:dGFndGFndGFndGFndGFn:Y2lwaGVydGV4dA==";

const q = <T = Record<string, unknown>>(uid: string, sql: string, params: unknown[] = []) =>
  as(db, user(uid), (tx) => tx.query<T>(sql, params)).then((r) => r.rows);
const one = async <T>(uid: string, sql: string, params: unknown[] = []) => (await q<{ r: T }>(uid, sql, params))[0]!.r;
const save = (uid: string, org: string, ct = CT) =>
  one<string>(uid, "select public.save_store_connection($1, 'asc', 'Apple (team key)', 'Key 2X9R…HF34', $2) as r", [org, ct]);

beforeAll(async () => {
  db = await freshDb();
  alice = await createUser(db, "alice@a.test"); // owner of A
  bob = await createUser(db, "bob@b.test"); // owner of B
  carol = await createUser(db, "carol@a.test"); // member of A
  dave = await createUser(db, "dave@a.test"); // admin of A
  orgA = await one<string>(alice, "select public.create_organization('Org A', 'org-a') as r");
  orgB = await one<string>(bob, "select public.create_organization('Org B', 'org-b') as r");
  await unlimited(db, orgA);
  await unlimited(db, orgB);
  await q(alice, "select public.add_member($1, 'carol@a.test', 'member')", [orgA]);
  await q(alice, "select public.add_member($1, 'dave@a.test', 'admin')", [orgA]);
  appA = (await q<{ id: string }>(alice, "insert into public.apps (org_id, platform, bundle_id, name) values ($1, 'ios', 'com.a.app', 'A') returning id", [orgA]))[0]!.id;
  appB = (await q<{ id: string }>(bob, "insert into public.apps (org_id, platform, bundle_id, name) values ($1, 'android', 'com.b.app', 'B') returning id", [orgB]))[0]!.id;
  connA = await save(alice, orgA);
});

describe("store connections", () => {
  it("only owners and admins can connect a store account", async () => {
    expect(await rejects(save(carol, orgA))).toMatch(/Only owners and admins/);
    expect(await rejects(save(bob, orgA))).toMatch(/Only owners and admins/);
    expect(await rejects(as(db, anon, (tx) => tx.query("select public.save_store_connection($1, 'asc', 'x', null, $2)", [orgA, CT])))).toMatch(
      /permission denied/,
    );
    // An admin may replace the key; the connection id stays the same (one per org and type).
    expect(await save(dave, orgA)).toBe(connA);
  });

  it("nobody can write connections directly, only through the function", async () => {
    expect(await rejects(q(alice, "insert into public.store_connections (org_id, type, label) values ($1, 'asc', 'x')", [orgA]))).toMatch(/permission denied/);
    expect(await rejects(q(alice, "update public.store_connections set status = 'error' where id = $1", [connA]))).toMatch(/permission denied/);
  });

  it("the encrypted key is never readable through the API, not even by the owner", async () => {
    for (const uid of [alice, dave, carol, bob]) {
      expect(await rejects(q(uid, "select * from private.store_connection_secrets"))).toMatch(/permission denied/);
      expect(await rejects(q(uid, "insert into private.store_connection_secrets (connection_id, org_id, ciphertext) values ($1, $2, $3)", [connA, orgA, CT]))).toMatch(
        /permission denied/,
      );
    }
    expect(await rejects(as(db, anon, (tx) => tx.query("select * from private.store_connection_secrets")))).toMatch(/permission denied/);
    // The visible row carries only a non-secret hint.
    const [row] = await q<Record<string, unknown>>(alice, "select * from public.store_connections where id = $1", [connA]);
    expect(Object.keys(row!).sort()).toEqual(
      ["created_at", "created_by", "id", "key_hint", "label", "last_checked_at", "last_error", "org_id", "status", "type", "updated_at"].sort(),
    );
    expect(JSON.stringify(row)).not.toContain(CT);
  });

  it("members see that a store is connected, other orgs and signed-out visitors see nothing", async () => {
    expect(await q(carol, "select id from public.store_connections")).toHaveLength(1);
    expect(await q(bob, "select id from public.store_connections")).toHaveLength(0);
    expect(await rejects(as(db, anon, (tx) => tx.query("select id from public.store_connections")))).toMatch(/permission denied/);
  });

  it("only the org's owners and admins can fetch the ciphertext for a server-side call", async () => {
    expect(await one(alice, "select public.store_connection_ciphertext($1) as r", [connA])).toBe(CT);
    expect(await one(dave, "select public.store_connection_ciphertext($1) as r", [connA])).toBe(CT);
    expect(await rejects(q(carol, "select public.store_connection_ciphertext($1)", [connA]))).toMatch(/Only owners and admins/);
    expect(await rejects(q(bob, "select public.store_connection_ciphertext($1)", [connA]))).toMatch(/Only owners and admins/);
    expect(await rejects(as(db, anon, (tx) => tx.query("select public.store_connection_ciphertext($1)", [connA])))).toMatch(/permission denied/);
  });

  it("rejects anything that isn't our ciphertext format", async () => {
    expect(await rejects(save(alice, orgA, "-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----"))).toMatch(/check constraint/);
  });

  it("only owners and admins record check results or disconnect", async () => {
    expect(await rejects(q(carol, "select public.mark_store_connection($1, false, 'nope')", [connA]))).toMatch(/Only owners and admins/);
    expect(await rejects(q(bob, "select public.mark_store_connection($1, false, 'nope')", [connA]))).toMatch(/Only owners and admins/);
    await q(dave, "select public.mark_store_connection($1, false, 'Apple did not accept this key')", [connA]);
    expect((await q<{ status: string; last_error: string }>(carol, "select status, last_error from public.store_connections"))[0]).toEqual({
      status: "error",
      last_error: "Apple did not accept this key",
    });

    await q(carol, "delete from public.store_connections where id = $1", [connA]); // member: silently nothing
    await q(bob, "delete from public.store_connections where id = $1", [connA]);
    expect(await q(alice, "select id from public.store_connections")).toHaveLength(1);
    await q(alice, "delete from public.store_connections where id = $1", [connA]);
    expect(await q(alice, "select id from public.store_connections")).toHaveLength(0);
    // The secret went with it.
    expect((await db.query<{ n: number }>("select count(*)::int as n from private.store_connection_secrets")).rows[0]!.n).toBe(0);
    connA = await save(alice, orgA);
  });
});

describe("store declarations", () => {
  const add = (uid: string, org: string, app: string, store = "app_store", source = "manual", types = ["DeviceID"], collects = true) =>
    q(uid, "insert into public.store_declarations (org_id, app_id, store, source, collects_data, data_types) values ($1, $2, $3, $4, $5, $6) returning id, created_by", [
      org,
      app,
      store,
      source,
      collects,
      types,
    ]);

  it("any member can add a declaration for their own org's app", async () => {
    const [row] = await add(carol, orgA, appA);
    expect(row!.created_by).toBe(carol);
    expect(await q(alice, "select id from public.store_declarations")).toHaveLength(1);
  });

  it("can't add one to another org, or to another org's app", async () => {
    expect(await rejects(add(bob, orgA, appA))).toMatch(/row-level security/);
    expect(await rejects(add(alice, orgA, appB, "google_play", "csv"))).toMatch(/foreign key|row-level security/);
    expect(await q(bob, "select id from public.store_declarations")).toHaveLength(0);
  });

  it("can't pretend a declaration was read from Apple, or spoof who added it", async () => {
    expect(await rejects(add(alice, orgA, appA, "app_store", "asc"))).toMatch(/row-level security/);
    expect(await rejects(add(alice, orgA, appA, "app_store", "csv"))).toMatch(/check constraint/);
    expect(
      await rejects(q(alice, "insert into public.store_declarations (org_id, app_id, store, source, collects_data, created_by) values ($1, $2, 'app_store', 'manual', false, $3)", [orgA, appA, bob])),
    ).toMatch(/permission denied/);
  });

  it("'collects no data' can't also list data types", async () => {
    expect(await rejects(add(alice, orgA, appA, "app_store", "manual", ["DeviceID"], false))).toMatch(/check constraint/);
  });

  it("declarations are append-only; only owners and admins delete", async () => {
    expect(await rejects(q(alice, "update public.store_declarations set data_types = '{}'"))).toMatch(/permission denied/);
    await q(carol, "delete from public.store_declarations");
    expect(await q(alice, "select id from public.store_declarations")).toHaveLength(1);
    await q(dave, "delete from public.store_declarations");
    expect(await q(alice, "select id from public.store_declarations")).toHaveLength(0);
  });

  it("signed-out visitors get nothing", async () => {
    expect(await rejects(as(db, anon, (tx) => tx.query("select * from public.store_declarations")))).toMatch(/permission denied/);
  });
});
