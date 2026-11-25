import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { anon, as, createUser, freshDb, rejects, user, unlimited } from "./db";

/** Phase 4 tables: monthly AI limits, per-org cache, usage log and rejections, all behind RLS. */

let db: PGlite;
let alice: string, bob: string, carol: string;
let orgA: string, orgB: string;
const key = (n: number) => n.toString(16).padStart(64, "0");

const createOrg = async (uid: string, slug: string) =>
  (await as(db, user(uid), (tx) => tx.query<{ id: string }>("select public.create_organization($1, $1) as id", [slug]))).rows[0]!.id;
const quota = async (uid: string, org: string) =>
  (await as(db, user(uid), (tx) => tx.query<{ q: { used: number; limit: number | null; remaining: number | null; plan: string } }>("select public.ai_quota($1) as q", [org]))).rows[0]!.q;
const record = (uid: string, org: string, k: string, content = '{"summary":"x"}') =>
  as(db, user(uid), (tx) => tx.query("select public.ai_record($1, 'explain', $2, $3::jsonb, 'demo', 'demo-model', 100, 50)", [org, k, content]));
const lookup = async (uid: string, org: string, k: string) =>
  (await as(db, user(uid), (tx) => tx.query<{ c: unknown }>("select public.ai_cache_lookup($1, 'explain', $2) as c", [org, k]))).rows[0]!.c;

beforeAll(async () => {
  db = await freshDb();
  alice = await createUser(db, "alice@a.test");
  bob = await createUser(db, "bob@b.test");
  carol = await createUser(db, "carol@a.test");
  orgA = await createOrg(alice, "org-a");
  orgB = await createOrg(bob, "org-b");
  await unlimited(db, orgA); // Free has one seat
  await as(db, user(alice), (tx) => tx.query("select public.add_member($1, 'carol@a.test')", [orgA]));
  await db.query("update public.organizations set plan = 'free' where id = $1", [orgA]);
});

describe("AI limits and usage", () => {
  it("plan limits come from the config table: free is 10 a month", async () => {
    expect(await quota(alice, orgA)).toMatchObject({ plan: "free", limit: 10, used: 0, remaining: 10 });
  });

  it("each fresh answer counts; cache hits are free and don't count", async () => {
    await record(alice, orgA, key(1));
    expect(await lookup(carol, orgA, key(1))).toEqual({ summary: "x" });
    expect(await lookup(carol, orgA, key(2))).toBeNull();
    const q = await quota(alice, orgA);
    expect(q.used).toBe(1);
    const rows = await as(db, user(alice), (tx) => tx.query<{ cached: boolean }>("select cached from public.ai_usage order by id"));
    expect(rows.rows.map((r) => r.cached)).toEqual([false, true]);
  });

  it("ai_reserve refuses once the month's limit is used up", async () => {
    for (let i = 10; i < 19; i++) await record(alice, orgA, key(i));
    expect((await quota(alice, orgA)).remaining).toBe(0);
    const msg = await rejects(as(db, user(alice), (tx) => tx.query("select public.ai_reserve($1)", [orgA])));
    expect(msg).toMatch(/Monthly AI limit reached/);
    // Org B is unaffected.
    await as(db, user(bob), (tx) => tx.query("select public.ai_reserve($1)", [orgB]));
  });

  it("enterprise is unlimited", async () => {
    await db.query("update public.organizations set plan = 'enterprise' where id = $1", [orgB]);
    expect(await quota(bob, orgB)).toMatchObject({ limit: null, remaining: null });
    await db.query("update public.organizations set plan = 'free' where id = $1", [orgB]);
  });
});

describe("AI isolation between organizations", () => {
  it("one org can't read, seed or count another org's cache or usage", async () => {
    await rejects(lookup(bob, orgA, key(1)));
    await rejects(record(bob, orgA, key(99)));
    await rejects(quota(bob, orgA));
    await rejects(as(db, user(bob), (tx) => tx.query("select public.ai_reserve($1)", [orgA])));
    // Same key in org B is a different cache entry.
    expect(await lookup(bob, orgB, key(1))).toBeNull();
    const usage = await as(db, user(bob), (tx) => tx.query("select * from public.ai_usage"));
    expect(usage.rows).toHaveLength(0);
  });

  it("nobody reads the cache table directly, and signed-out visitors get nothing", async () => {
    expect(await rejects(as(db, user(alice), (tx) => tx.query("select * from public.ai_cache")))).toMatch(/permission denied/);
    for (const t of ["ai_usage", "ai_cache", "rejections", "ai_plan_limits"]) {
      expect(await rejects(as(db, anon, (tx) => tx.query(`select * from public.${t}`)))).toMatch(/permission denied/);
    }
    await rejects(as(db, anon, (tx) => tx.query("select public.ai_quota($1)", [orgA])));
  });

  it("members can't raise their own limits", async () => {
    await rejects(as(db, user(alice), (tx) => tx.query("update public.ai_plan_limits set monthly_limit = 999999 where plan = 'free'")));
    await rejects(as(db, user(alice), (tx) => tx.query("insert into public.ai_usage (org_id, kind, cached) values ($1, 'explain', true)", [orgA])));
    // Wiping the month's usage to reset the count is refused.
    await rejects(as(db, user(alice), (tx) => tx.query("delete from public.ai_usage where org_id = $1", [orgA])));
    expect((await quota(alice, orgA)).used).toBe(10);
  });
});

describe("rejections", () => {
  const insert = (uid: string, org: string, by = uid) =>
    as(db, user(uid), (tx) =>
      tx.query<{ id: string }>(
        "insert into public.rejections (org_id, platform, guidelines, summary, linked_rule_ids, created_by) values ($1, 'ios', '{5.1.1}', 'Camera purpose string missing', '{IOS-PERM-001}', $2) returning id",
        [org, by],
      ),
    );

  it("members add and read their org's rejections; others can't", async () => {
    const id = (await insert(carol, orgA)).rows[0]!.id;
    expect((await as(db, user(alice), (tx) => tx.query("select id from public.rejections"))).rows).toHaveLength(1);
    expect((await as(db, user(bob), (tx) => tx.query("select id from public.rejections"))).rows).toHaveLength(0);
    await rejects(insert(bob, orgA));
    await rejects(insert(carol, orgA, alice)); // can't attribute it to someone else
    // Bob can't write a reply onto org A's rejection.
    await as(db, user(bob), (tx) => tx.query("update public.rejections set reply_draft = 'x' where id = $1", [id]));
    const r = await db.query<{ reply_draft: string | null }>("select reply_draft from public.rejections where id = $1", [id]);
    expect(r.rows[0]!.reply_draft).toBeNull();
  });

  it("members can't approve their own rejection into a rule", async () => {
    const msg = await rejects(as(db, user(alice), (tx) => tx.query("update public.rejections set status = 'approved'")));
    expect(msg).toMatch(/permission denied/);
  });
});

describe("rejection app links", () => {
  it("can't link a rejection to another org's app", async () => {
    const appB = (await as(db, user(bob), (tx) => tx.query<{ id: string }>("insert into public.apps (org_id, platform, bundle_id, name) values ($1, 'ios', 'b.app', 'B') returning id", [orgB]))).rows[0]!.id;
    await rejects(
      as(db, user(alice), (tx) =>
        tx.query("insert into public.rejections (org_id, app_id, platform, summary, created_by) values ($1, $2, 'ios', 's', $3)", [orgA, appB, alice]),
      ),
    );
  });
});
