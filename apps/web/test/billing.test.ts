import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { anon, as, createUser, freshDb, user } from "./db";
import { changePlan, createCheckout, PolarError, polarEnv, portalUrl, readSubscription, type Fetch, type PolarEnv } from "../lib/billing/polar";
import { handlePolarWebhook, syncOrg, type ServiceRpc } from "../lib/billing/service";
import { verifyWebhook } from "../lib/billing/webhook";
import { runAlerts } from "../lib/alerts/run";
import { dueAlerts, isSlackWebhook, postSlack, slackMessage } from "../lib/alerts/slack";
import { encryptSecret } from "../lib/store/crypto";
import { validateReport } from "../lib/report";
import { fixtureReports } from "./db";

const P = { POLAR_PRODUCT_PRO_MONTH: randomUUID(), POLAR_PRODUCT_PRO_YEAR: randomUUID(), POLAR_PRODUCT_AGENCY_MONTH: randomUUID(), POLAR_PRODUCT_AGENCY_YEAR: randomUUID() };
const env = polarEnv({ POLAR_ACCESS_TOKEN: "t", ...P })!;
const SERVICE = randomBytes(32).toString("hex");
const keyBytes = randomBytes(32);
const SECRET = `whsec_${keyBytes.toString("base64")}`;
const sign = (id: string, ts: number, body: string, key: Buffer = keyBytes) => `v1,${createHmac("sha256", key).update(`${id}.${ts}.${body}`).digest("base64")}`;
const sec = () => Math.floor(Date.now() / 1000);
const headers = (id: string, ts: number, sig: string) => new Headers({ "webhook-id": id, "webhook-timestamp": String(ts), "webhook-signature": sig });

let db: PGlite;
let owner: string;
let org: string;
const rpc: ServiceRpc = async (fn, args) => {
  try {
    const keys = Object.keys(args);
    const r = await as(db, anon, (tx) => tx.query<{ r: unknown }>(`select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")}) as r`, Object.values(args)));
    return { data: r.rows[0]?.r, error: null };
  } catch (e) {
    return { data: null, error: { code: (e as { code?: string }).code, message: (e as Error).message } };
  }
};
const deps = { rpc, env, serviceSecret: SERVICE, webhookSecret: SECRET };
const planNow = async () => ((await as(db, user(owner), (tx) => tx.query<{ r: { plan: string } }>("select public.org_entitlements($1) as r", [org]))).rows[0]!.r).plan;
const sub = (o: Record<string, unknown> = {}) => ({
  id: "sub_1", status: "active", product_id: P.POLAR_PRODUCT_PRO_MONTH, current_period_end: new Date(Date.now() + 30 * 864e5).toISOString(), cancel_at_period_end: false,
  modified_at: new Date().toISOString(), metadata: { org_id: org }, customer: { external_id: owner }, ...o,
});
const post = (type: string, data: unknown, o: { id?: string; sig?: string; ts?: number } = {}) => {
  const body = JSON.stringify({ type, data });
  const id = o.id ?? randomUUID();
  const ts = o.ts ?? sec();
  return handlePolarWebhook(new Request("http://x/api/webhooks/polar", { method: "POST", body, headers: headers(id, ts, o.sig ?? sign(id, ts, body)) }), deps);
};

beforeAll(async () => {
  db = await freshDb();
  await db.query("insert into private.service_secrets (name, secret_sha256) values ('server', $1)", [createHash("sha256").update(SERVICE).digest("hex")]);
  owner = await createUser(db, "o@a.test");
  org = (await as(db, user(owner), (tx) => tx.query<{ r: string }>("select public.create_organization('A', 'org-a') as r"))).rows[0]!.r;
});

describe("webhook signatures", () => {
  it("accepts the standard key, Polar's older key, and a second signature during rotation", () => {
    const ts = sec();
    expect(verifyWebhook("b", headers("i", ts, sign("i", ts, "b")), SECRET).ok).toBe(true);
    expect(verifyWebhook("b", headers("i", ts, sign("i", ts, "b", Buffer.from(SECRET))), SECRET).ok).toBe(true);
    expect(verifyWebhook("b", headers("i", ts, `v1,AAAA ${sign("i", ts, "b")}`), SECRET).ok).toBe(true);
  });
  it("refuses a changed body, another key, an old message, missing headers and an empty secret", () => {
    const ts = sec();
    const good = sign("i", ts, "b");
    expect(verifyWebhook("B", headers("i", ts, good), SECRET).ok).toBe(false);
    expect(verifyWebhook("b", headers("j", ts, good), SECRET).ok).toBe(false);
    expect(verifyWebhook("b", headers("i", ts, sign("i", ts, "b", randomBytes(32))), SECRET).ok).toBe(false);
    expect(verifyWebhook("b", headers("i", ts - 3600, sign("i", ts - 3600, "b")), SECRET)).toMatchObject({ error: "too old" });
    expect(verifyWebhook("b", new Headers(), SECRET).ok).toBe(false);
    expect(verifyWebhook("b", headers("i", ts, sign("i", ts, "b", Buffer.alloc(0))), "").ok).toBe(false);
  });
});

describe("from Polar's notice to the plan", () => {
  it("a purchase switches the plan on; a forged notice doesn't", async () => {
    expect((await post("subscription.active", sub({ product_id: P.POLAR_PRODUCT_AGENCY_MONTH }), { sig: "v1,AAAA" })).status).toBe(403);
    expect(await planNow()).toBe("free");
    const r = await post("subscription.active", sub());
    expect([r.status, await r.text()]).toEqual([202, "applied"]);
    expect(await planNow()).toBe("pro");
  });
  it("upgrade, cancel, resume, revoke", async () => {
    const at = (s: number) => new Date(Date.now() + s * 1000).toISOString();
    await post("subscription.updated", sub({ product_id: P.POLAR_PRODUCT_AGENCY_YEAR, modified_at: at(1) }));
    expect(await planNow()).toBe("agency");
    await post("subscription.canceled", sub({ product_id: P.POLAR_PRODUCT_AGENCY_YEAR, cancel_at_period_end: true, modified_at: at(2) }));
    expect(await planNow()).toBe("agency");
    await post("subscription.uncanceled", sub({ product_id: P.POLAR_PRODUCT_AGENCY_YEAR, modified_at: at(3) }));
    await post("subscription.revoked", sub({ product_id: P.POLAR_PRODUCT_AGENCY_YEAR, status: "active", modified_at: at(4) }));
    expect(await planNow()).toBe("free");
  });
  it("ignores other products, other events and unknown organizations, and asks for a retry when saving fails", async () => {
    expect(await (await post("subscription.active", sub({ product_id: randomUUID() }))).text()).toBe("ignored");
    expect(await (await post("order.paid", sub())).text()).toBe("ignored");
    expect(await (await post("subscription.active", sub({ metadata: {} }))).text()).toBe("ignored");
    expect(await (await post("subscription.active", sub({ id: "z", metadata: { org_id: randomUUID() } }))).text()).toBe("unknown organization");
    await expect(handlePolarWebhook(
      (() => { const body = JSON.stringify({ type: "subscription.active", data: sub({ id: "q" }) }); const ts = sec(); return new Request("http://x", { method: "POST", body, headers: headers("q", ts, sign("q", ts, body)) }); })(),
      { ...deps, serviceSecret: "x".repeat(40) },
    )).rejects.toThrow(/Not allowed/);
    expect(await planNow()).toBe("free");
  });
  it("after checkout it asks Polar directly and takes the live subscription of this organization only", async () => {
    const items = [sub({ id: "old", status: "canceled", modified_at: new Date(Date.now() + 9e6).toISOString() }), sub({ id: "other", metadata: { org_id: randomUUID() }, product_id: P.POLAR_PRODUCT_AGENCY_MONTH }), sub({ id: "new", modified_at: new Date(Date.now() + 8e6).toISOString() })];
    const f: Fetch = async () => Response.json({ items });
    await syncOrg(deps, f, org, owner);
    expect(await planNow()).toBe("pro");
  });
});

describe("Polar calls", () => {
  const record = (answer: unknown, status = 200) => {
    const calls: { url: string; method: string; headers: Record<string, string>; body: Record<string, unknown> }[] = [];
    const f = (async (url: string, init: RequestInit) => {
      calls.push({ url, method: init.method!, headers: init.headers as Record<string, string>, body: init.body ? JSON.parse(String(init.body)) : {} });
      return Response.json(answer, { status });
    }) as unknown as Fetch;
    return { calls, f };
  };
  it("needs every product, uses the sandbox unless told otherwise, and pins the API version", async () => {
    expect(polarEnv({ POLAR_ACCESS_TOKEN: "t" })).toBeNull();
    expect(polarEnv({ ...P })).toBeNull();
    expect(env.base).toBe("https://sandbox-api.polar.sh");
    expect(polarEnv({ POLAR_ACCESS_TOKEN: "t", POLAR_SERVER: "production", ...P })!.base).toBe("https://api.polar.sh");
    const { calls, f } = record({ url: "https://sandbox.polar.sh/checkout/x" });
    await createCheckout(env, f, { orgId: org, userId: owner, plan: "agency", interval: "year", returnUrl: "https://a.test/b" });
    expect(calls[0]).toMatchObject({ url: "https://sandbox-api.polar.sh/v1/checkouts/", method: "POST", body: { products: [P.POLAR_PRODUCT_AGENCY_YEAR], external_customer_id: owner, metadata: { org_id: org }, success_url: "https://a.test/b?checkout=done" } });
    expect(calls[0]!.headers["polar-version"]).toBe("2026-10");
  });
  it("charges upgrades now, delays downgrades, explains a declined card, and never redirects off polar.sh", async () => {
    const up = record(sub());
    await changePlan(env, up.f, "s", "agency", "month", true);
    const down = record(sub());
    await changePlan(env, down.f, "s", "pro", "month", false);
    expect([up.calls[0]!.body.proration_behavior, down.calls[0]!.body.proration_behavior]).toEqual(["invoice", "next_period"]);
    await expect(changePlan(env, record({}, 402).f, "s", "pro", "month", true)).rejects.toThrow(/declined/);
    await expect(createCheckout(env, record({ url: "https://evil.test/polar.sh/" }).f, { orgId: org, userId: owner, plan: "pro", interval: "month", returnUrl: "https://a" })).rejects.toBeInstanceOf(PolarError);
    expect(await portalUrl(env, record({ customer_portal_url: "https://polar.sh/a/portal" }).f, owner, "https://a")).toBe("https://polar.sh/a/portal");
  });
  it("lets Polar ask for the email when it refuses ours, and only then", async () => {
    const bodies: Record<string, unknown>[] = [];
    const answer = (status: number, body: unknown): Fetch => (async (_: string, i: RequestInit) => {
      bodies.push(JSON.parse(String(i.body)) as Record<string, unknown>);
      return bodies.length === 1 ? Response.json(body, { status }) : Response.json({ url: "https://polar.sh/checkout/x" });
    }) as unknown as Fetch;
    const a = { orgId: org, userId: owner, email: "o@a.test", plan: "pro", interval: "month", returnUrl: "https://a" } as const;
    expect(await createCheckout(env, answer(422, { detail: [{ loc: ["body", "CheckoutProductsCreate", "customer_email"], msg: "not a valid email" }] }), a)).toBe("https://polar.sh/checkout/x");
    expect(bodies.map((b) => b.customer_email)).toEqual(["o@a.test", undefined]);
    expect(bodies[1]).toMatchObject({ external_customer_id: owner, metadata: { org_id: org } });
    bodies.length = 0;
    await expect(createCheckout(env, answer(422, { detail: [{ loc: ["body", "products"] }] }), a)).rejects.toThrow(/refused/);
    expect(bodies).toHaveLength(1);
  });
  it("sees a scheduled change, and says so when another one is refused", async () => {
    const at = new Date(Date.now() + 5 * 864e5).toISOString();
    expect(readSubscription(env, sub())!.scheduled).toBeNull();
    expect(readSubscription(env, sub({ pending_update: { product_id: P.POLAR_PRODUCT_PRO_YEAR, applies_at: at } }))!.scheduled).toEqual({ plan: "pro", interval: "year", at });
    expect(readSubscription(env, sub({ pending_update: { product_id: randomUUID(), applies_at: at } }))!.scheduled).toBeNull();
    expect(readSubscription(env, sub({ pending_update: { product_id: null, seats: 2, applies_at: at } }))!.scheduled).toBeNull();
    await expect(changePlan(env, record({}, 409).f, "s", "pro", "month", false)).rejects.toThrow(/already scheduled/);
  });
  it("reads only well-formed subscriptions of our products", () => {
    expect(readSubscription(env as PolarEnv, sub())).toMatchObject({ plan: "pro", interval: "month", payer: owner });
    for (const bad of [null, {}, sub({ product_id: "x" }), sub({ metadata: { org_id: "1 or 1=1" } })]) expect(readSubscription(env, bad)).toBeNull();
  });
});

describe("Slack deadline alerts", () => {
  const now = new Date("2026-11-25T08:00:00Z");
  const app = (deadlines: unknown) => ({ id: "a1", name: "My <App>", platform: "android", deadlines }) as never;
  const d = (date: string, status = "due") => ({ date, title: "16 KB memory pages", status, detail: "2 libraries aren't aligned." });
  it("fires once per milestone, only for dates the build doesn't meet", () => {
    const keys = (date: string, sent: string[] = [], status = "due") => dueAlerts({ apps: [app([d(date, status)])], sent }, now).map((x) => [x.days, x.key.split("|").pop()]);
    expect(keys("2027-06-01")).toEqual([]);
    expect(keys("2027-02-01")).toEqual([[68, "90"]]);
    expect(keys("2026-12-02")).toEqual([[7, "7"]]);
    expect(keys("2026-11-26")).toEqual([[1, "1"]]);
    expect(keys("2026-08-31")).toEqual([[-86, "0"]]);
    expect(keys("2026-12-02", [], "ok")).toEqual([]);
    expect(keys("2026-12-02", [], "check")).toEqual([]);
    const key = dueAlerts({ apps: [app([d("2026-12-02")])], sent: [] }, now)[0]!.key;
    expect(keys("2026-12-02", [key])).toEqual([]);
  });
  it("escapes names and only ever posts to Slack", async () => {
    const due = dueAlerts({ apps: [app([d("2026-12-02")])], sent: [] }, now);
    const text = slackMessage("A&B", "org-a", due, "https://x.test").text;
    expect(text).toContain("My &lt;App&gt;");
    expect(text).toContain("in 7 days");
    for (const bad of ["http://hooks.slack.com/services/A/B/C", "https://hooks.slack.com.evil.test/services/A/B/C", "https://hooks.slack.com/services/A/B/C?x", "https://169.254.169.254/"]) {
      expect(isSlackWebhook(bad)).toBe(false);
      expect(await postSlack((() => { throw new Error("must not be called"); }) as never, bad, { text })).toMatch(/Not a Slack/);
    }
  });
  it("end to end: agency only, sends once, keeps the error when Slack refuses, stores the webhook encrypted", async () => {
    const key = randomBytes(32);
    const url = "https://hooks.slack.com/services/T0/B0/abc123";
    await db.query("update public.organizations set plan = 'agency', plan_expires_at = null where id = $1", [org]);
    await as(db, user(owner), (tx) => tx.query("select public.save_slack_alerts($1, 'x', $2)", [org, encryptSecret(url, org, key)]));
    const report = fixtureReports()[1]!;
    report.deadlines = [{ date: "2026-12-02", title: "16 KB memory pages", status: "due", detail: "x" }];
    const v = validateReport(report);
    expect(v.ok).toBe(true);
    await as(db, user(owner), (tx) => tx.query("select public.ingest_web_scan($1, $2::jsonb)", [org, JSON.stringify((v as { value: unknown }).value)]));
    const sent: string[] = [];
    const slack = (status: number) => (async (u: string, i: RequestInit) => { sent.push(`${u} ${String(i.body)}`); return new Response("", { status }); }) as never;
    const go = (status: number) => runAlerts({ rpc, secret: SERVICE, key, fetch: slack(status), appUrl: "https://x.test", now });
    expect(await go(404)).toEqual({ sent: 0, failed: 1 });
    expect((await db.query<{ last_error: string }>("select last_error from public.org_alerts")).rows[0]!.last_error).toMatch(/404/);
    expect(await go(200)).toEqual({ sent: 1, failed: 0 });
    expect(await go(200)).toEqual({ sent: 0, failed: 0 });
    expect(sent).toHaveLength(2);
    expect(sent[1]).toContain(url);
    await db.query("delete from private.alert_log");
    await db.query("update public.organizations set plan = 'pro' where id = $1", [org]);
    expect(await go(200)).toEqual({ sent: 0, failed: 0 });
  });
});

it("cleans the deadlines of an uploaded report", () => {
  const r = fixtureReports()[0]!;
  (r as { deadlines: unknown }).deadlines = [{ date: "2026-12-02", title: "t", status: "due", detail: "d", url: "javascript:alert(1)", extra: 1 }, { date: "soon" }, "x"];
  const v = validateReport(r);
  expect(v.ok && v.value.deadlines).toEqual([{ date: "2026-12-02", title: "t", status: "due", detail: "d" }]);
});
