import { beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createHash, randomUUID } from "node:crypto";
import { anon, as, createUser, fixtureReports, freshDb, rejects, user } from "./db";
import { PLANS } from "../lib/plans";
import { generateToken } from "../lib/tokens";

/** Every promise on the pricing page, enforced by the database. */
const SECRET = "test-service-secret-0123456789abcdef";
let db: PGlite;
let owner: string;
let org: string;
const one = async <T>(uid: string | null, sql: string, args: unknown[] = []) => (await as(db, uid ? user(uid) : anon, (tx) => tx.query<{ r: T }>(sql, args))).rows[0]!.r;
const run = (uid: string | null, sql: string, args: unknown[] = []) => as(db, uid ? user(uid) : anon, (tx) => tx.query(sql, args));
const setPlan = (plan: string, expires: string | null = null) => db.query("update public.organizations set plan = $2, plan_expires_at = $3 where id = $1", [org, plan, expires]);
const addApp = (n: number) => run(owner, "insert into public.apps (org_id, platform, bundle_id, name) values ($1, 'ios', $2, 'A')", [org, `com.example.app${n}`]);
const ent = () => one<Record<string, unknown> & { apps: { limit: number | null; used: number }; members: { limit: number | null }; plan: string }>(owner, "select public.org_entitlements($1) as r", [org]);
const day = 86_400_000;
const iso = (ms: number) => new Date(Date.now() + ms).toISOString();
let ev = 0;
const apply = (o: { status?: string; plan?: string; sub?: string; at?: string; end?: string; cancel?: boolean; id?: string; secret?: string; org?: string; payer?: string }) =>
  one<string>(null, "select public.apply_subscription($1,$2,$3,$4,$5,$6,$7,'month',$8,$9,$10) as r", [
    o.secret ?? SECRET, o.id ?? `ev${ev++}`, o.at ?? iso(0), o.org ?? org, o.sub ?? "sub_1", o.payer ?? owner, o.plan ?? "pro", o.status ?? "active", o.end ?? iso(30 * day), o.cancel ?? false,
  ]);

beforeEach(async () => {
  db = await freshDb();
  await db.query("insert into private.service_secrets (name, secret_sha256) values ('server', $1)", [createHash("sha256").update(SECRET).digest("hex")]);
  owner = await createUser(db, "owner@a.test");
  org = await one<string>(owner, "select public.create_organization('A', 'org-a') as r");
});

it("the pricing page and the database agree", async () => {
  const rows = (await db.query<Record<string, unknown>>("select l.*, a.monthly_limit from public.plan_limits l join public.ai_plan_limits a using (plan)")).rows;
  expect(rows).toHaveLength(PLANS.length);
  for (const p of PLANS) {
    const r = rows.find((x) => x.plan === p.id)!;
    expect({ apps: r.apps, members: r.members, ai: r.monthly_limit, storeComparison: r.store_comparison, clientReports: r.client_reports, slackAlerts: r.slack_alerts }).toEqual(p.limits);
    const says = p.features.join(" | ");
    if (p.limits.apps && p.id !== "enterprise") expect(says).toMatch(new RegExp(`\\b${p.limits.apps} apps?\\b`));
    if (p.limits.ai) expect(says).toContain(`${p.limits.ai.toLocaleString("en-US")} AI requests`);
  }
});

describe("app limit", () => {
  it.each([["free", 1], ["pro", 5], ["agency", 30]] as const)("%s allows %i", async (plan, n) => {
    await setPlan(plan);
    for (let i = 0; i < n; i++) await addApp(i);
    expect(await rejects(addApp(99))).toMatch(new RegExp(`includes ${n} app`));
    expect((await ent()).apps).toEqual({ limit: n, used: n });
  });
  it("enterprise is unlimited", async () => {
    await setPlan("enterprise");
    for (let i = 0; i < 35; i++) await addApp(i);
  });
  it("uploads can't go around it, and after a downgrade only the oldest apps accept scans while old scans stay", async () => {
    await setPlan("pro");
    const t = generateToken();
    await run(owner, "insert into public.api_tokens (org_id, name, token_hash, token_prefix) values ($1, 'ci', $2, $3)", [org, t.hash, t.prefix]);
    const upload = (i: number) => run(null, "select public.ingest_scan_with_token($1, $2::jsonb, 'cli', '{}')", [t.token, JSON.stringify(fixtureReports()[i])]);
    await upload(0);
    await upload(1);
    await setPlan("free");
    await upload(0);
    expect(await rejects(upload(1))).toMatch(/over that limit/);
    expect(await one<number>(owner, "select count(*)::int as r from public.scans")).toBe(3);
    const other = fixtureReports()[0]!;
    other.facts.bundleId = "com.brand.new";
    expect(await rejects(run(null, "select public.ingest_scan_with_token($1, $2::jsonb, 'cli', '{}')", [t.token, JSON.stringify(other)]))).toMatch(/Free plan includes 1 app/);
    expect(await rejects(run(owner, "select public.ingest_web_scan($1, $2::jsonb)", [org, JSON.stringify(other)]))).toMatch(/Free plan/);
  });
});

describe("team limit", () => {
  const add = async (n: number) => {
    await createUser(db, `m${n}@a.test`);
    return run(owner, "select public.add_member($1, $2)", [org, `m${n}@a.test`]);
  };
  it("free 1, pro 3, agency unlimited", async () => {
    expect(await rejects(add(1))).toMatch(/Free plan includes 1 team member/);
    await setPlan("pro");
    await add(2);
    await add(3);
    expect(await rejects(add(4))).toMatch(/Pro plan includes 3 team members/);
    await setPlan("agency");
    for (let i = 5; i < 12; i++) await add(i);
  });
  it("direct inserts are limited too", async () => {
    const other = await createUser(db, "x@a.test");
    expect(await rejects(run(owner, "insert into public.members (org_id, user_id) values ($1, $2)", [org, other]))).toMatch(/Free plan/);
  });
  it("2 free organizations per person", async () => {
    await run(owner, "select public.create_organization('B', 'org-b')");
    expect(await rejects(run(owner, "select public.create_organization('C', 'org-c')"))).toMatch(/2 organizations/);
    await setPlan("pro");
    await run(owner, "select public.create_organization('C', 'org-c')");
  });
});

describe("feature gates", () => {
  const declare = async () => {
    const app = (await db.query<{ id: string }>("select id from public.apps where org_id = $1", [org])).rows[0]!.id;
    return run(owner, "insert into public.store_declarations (org_id, app_id, store, source, collects_data, data_types) values ($1, $2, 'app_store', 'manual', true, '{DeviceID}')", [org, app]);
  };
  const ct = "v1:AAAA:AAAA:AAAA";
  it("store comparison: pro and up; hidden (not deleted) after a downgrade", async () => {
    await addApp(1);
    expect(await rejects(declare())).toMatch(/part of Pro/);
    expect(await rejects(run(owner, "select public.save_store_connection($1, 'asc', 'Apple', 'Key', $2)", [org, ct]))).toMatch(/part of Pro/);
    await setPlan("pro");
    await declare();
    await run(owner, "select public.save_store_connection($1, 'asc', 'Apple', 'Key', $2)", [org, ct]);
    const seen = () => one<number>(owner, "select count(*)::int as r from public.store_declarations");
    expect(await seen()).toBe(1);
    await setPlan("free");
    expect(await seen()).toBe(0);
    await setPlan("agency");
    expect(await seen()).toBe(1);
  });
  it("Slack alerts and report branding: agency only, owners and admins only", async () => {
    const slack = (u: string) => run(u, "select public.save_slack_alerts($1, 'hooks…', $2)", [org, ct]);
    const brand = (u: string, logo: string | null = null) => run(u, "select public.save_branding($1, 'Studio', '#FF0000', '', $2, false)", [org, logo]);
    for (const p of ["free", "pro"]) {
      await setPlan(p);
      expect(await rejects(slack(owner))).toMatch(/Agency/);
      expect(await rejects(brand(owner))).toMatch(/Agency/);
    }
    await setPlan("agency");
    await slack(owner);
    await brand(owner, "data:image/png;base64,iVBORw0K");
    expect(await rejects(brand(owner, "data:image/svg+xml;base64,AAAA"))).toMatch(/check constraint/);
    expect(await rejects(run(owner, "select ciphertext from private.org_alert_secrets"))).toMatch(/permission denied/);
    const m = await createUser(db, "m@a.test");
    await run(owner, "select public.add_member($1, 'm@a.test')", [org]);
    expect(await rejects(slack(m))).toMatch(/Only owners/);
    expect(await rejects(brand(m))).toMatch(/Only owners/);
  });
  it("AI requests follow the plan that counts now", async () => {
    const q = () => one<{ limit: number | null }>(owner, "select public.ai_quota($1) as r", [org]);
    await setPlan("pro", iso(day));
    expect((await q()).limit).toBe(200);
    await setPlan("pro", iso(-day));
    expect((await q()).limit).toBe(10);
  });
});

describe("subscriptions", () => {
  const plan = async () => (await ent()).plan;
  it("buying, renewing, upgrading, canceling and ending", async () => {
    expect(await plan()).toBe("free");
    expect(await apply({ at: iso(1000) })).toBe("applied");
    expect(await plan()).toBe("pro");
    await apply({ plan: "agency", at: iso(2000) });
    expect(await plan()).toBe("agency");
    await apply({ plan: "agency", at: iso(3000), cancel: true });
    expect(await plan()).toBe("agency"); // paid until the period ends
    await apply({ plan: "agency", at: iso(4000), status: "canceled" });
    expect(await plan()).toBe("free");
  });
  it("access ends at the period's end when canceled, 3 days later when a renewal notice is missing", async () => {
    await apply({ end: iso(-day) });
    expect(await plan()).toBe("pro");
    await apply({ end: iso(-4 * day), at: iso(1000) });
    expect(await plan()).toBe("free");
    await apply({ end: iso(-60_000), cancel: true, at: iso(2000) });
    expect(await plan()).toBe("free");
  });
  it("a failed payment keeps access for 7 days, not longer on each retry", async () => {
    await apply({});
    await apply({ status: "past_due", at: iso(1000) });
    expect(await plan()).toBe("pro");
    const until = await one<string>(owner, "select plan_expires_at as r from public.organizations");
    expect(new Date(until).getTime()).toBeLessThan(Date.now() + 7.1 * day);
    await apply({ status: "past_due", at: iso(2000) });
    expect(await one<string>(owner, "select plan_expires_at as r from public.organizations")).toEqual(until);
    await apply({ status: "active", at: iso(3000) });
    expect(new Date(await one<string>(owner, "select plan_expires_at as r from public.organizations")).getTime()).toBeGreaterThan(Date.now() + 20 * day);
  });
  it("ignores repeats, late older events, and an old subscription ending", async () => {
    await apply({ id: "e1", at: iso(5000) });
    expect(await apply({ id: "e1", status: "canceled", at: iso(6000) })).toBe("duplicate");
    expect(await apply({ status: "canceled", at: iso(1000) })).toBe("stale");
    expect(await apply({ sub: "sub_old", status: "canceled", at: iso(9000) })).toBe("other subscription");
    expect(await plan()).toBe("pro");
    expect(await apply({ org: randomUUID() })).toBe("unknown organization");
  });
  it("nobody without the server's secret can change a plan, not even an owner", async () => {
    expect(await rejects(apply({ secret: "wrong-secret-wrong-secret-wrong-secret" }))).toMatch(/Not allowed/);
    expect(await rejects(apply({ secret: "" }))).toMatch(/Not allowed/);
    expect(await rejects(run(owner, "select public.apply_subscription($1,'x',now(),$2,'s',$3,'agency','month','active',now(),false)", [SECRET, org, owner]))).toMatch(/permission denied/);
    expect(await rejects(run(owner, "update public.organizations set plan_expires_at = null where id = $1", [org]))).toMatch(/permission denied/);
    expect(await rejects(run(owner, "insert into public.subscriptions (org_id, subscription_id, plan, billing_interval, status, event_at) values ($1,'s','agency','month','active',now())", [org]))).toMatch(/permission denied/);
    expect(await rejects(run(owner, "update public.plan_limits set apps = 99"))).toMatch(/permission denied/);
    for (const fn of ["alert_targets", "subscriptions_to_check"]) expect(await rejects(run(null, `select public.${fn}('nope')`))).toMatch(/Not allowed/);
    await db.query("delete from private.service_secrets");
    expect(await rejects(apply({}))).toMatch(/Not allowed/); // not set up means closed
  });
  it("members and other organizations can't see the subscription; a paying organization can't be deleted", async () => {
    await apply({ plan: "agency" });
    const m = await createUser(db, "m@a.test");
    await run(owner, "select public.add_member($1, 'm@a.test')", [org]);
    const stranger = await createUser(db, "s@s.test");
    for (const u of [m, stranger]) expect(await one<number>(u, "select count(*)::int as r from public.subscriptions")).toBe(0);
    expect(await rejects(run(stranger, "select public.org_entitlements($1)", [org]))).toMatch(/not a member/);
    expect(await rejects(run(owner, "delete from public.organizations where id = $1", [org]))).toMatch(/Cancel the subscription/);
    await apply({ plan: "agency", cancel: true, at: iso(9000) });
    await run(owner, "delete from public.organizations where id = $1", [org]);
  });
  it("lists subscriptions whose renewal notice never came", async () => {
    await apply({ end: iso(-1000) });
    expect((await run(null, "select * from public.subscriptions_to_check($1)", [SECRET])).rows).toEqual([{ org_id: org, payer: owner }]);
  });
});
