import type { Interval, PaidPlan } from "../plans";

/** Polar (polar.sh), merchant of record: it sells, collects sales tax and pays out. Plain HTTPS calls, pinned API version. */
export const POLAR_VERSION = "2026-10";
export type PolarEnv = { token: string; base: string; products: Record<`${PaidPlan}_${Interval}`, string> };
export type Fetch = typeof fetch;

const PRODUCT_KEYS = ["pro_month", "pro_year", "agency_month", "agency_year"] as const;
const isUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(v);

/** Null until payments are set up: the dashboard then says so instead of showing a broken button. */
export function polarEnv(env: Record<string, string | undefined> = process.env): PolarEnv | null {
  const token = env.POLAR_ACCESS_TOKEN;
  const products = {} as PolarEnv["products"];
  for (const k of PRODUCT_KEYS) {
    const id = env[`POLAR_PRODUCT_${k.toUpperCase()}`];
    if (!isUuid(id)) return null;
    products[k] = id;
  }
  if (!token) return null;
  return { token, products, base: env.POLAR_SERVER === "production" ? "https://api.polar.sh" : "https://sandbox-api.polar.sh" };
}

export function productFor(env: PolarEnv, plan: PaidPlan, interval: Interval): string {
  return env.products[`${plan}_${interval}`];
}
/** Which plan a product is. Only products we configured count: metadata and names are never trusted for this. */
export function planForProduct(env: PolarEnv, productId: unknown): { plan: PaidPlan; interval: Interval } | null {
  for (const k of PRODUCT_KEYS) if (env.products[k] === productId) return { plan: k.split("_")[0] as PaidPlan, interval: k.split("_")[1] as Interval };
  return null;
}

export class PolarError extends Error {
  /** `detail` is Polar's raw answer: for our own decisions, never shown to people. */
  constructor(message: string, readonly status: number, readonly detail = "") {
    super(message);
  }
}

async function call(env: PolarEnv, f: Fetch, method: string, path: string, body?: unknown): Promise<unknown> {
  let res: Response;
  try {
    res = await f(env.base + path, {
      method,
      headers: { authorization: `Bearer ${env.token}`, "polar-version": POLAR_VERSION, accept: "application/json", ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
  } catch {
    throw new PolarError("The payment service didn't answer. Try again in a minute.", 0);
  }
  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 2000);
    console.error("polar", method, path.split("?")[0], res.status, detail.slice(0, 300));
    throw new PolarError(
      res.status === 402 ? "The card was declined. Update your payment method and try again."
        : res.status === 409 ? "A plan change is already scheduled. Choose “Manage billing”, cancel that change, then try again."
          : "The payment service refused that. Try again, or contact support.",
      res.status, detail);
  }
  return res.json();
}

const httpsUrl = (v: unknown): string => {
  if (typeof v === "string" && /^https:\/\/(?:[\w-]+\.)*polar\.sh\//.test(v)) return v;
  throw new PolarError("The payment service sent an unexpected answer.", 502);
};

export async function createCheckout(env: PolarEnv, f: Fetch, a: { orgId: string; userId: string; email?: string; plan: PaidPlan; interval: Interval; returnUrl: string }): Promise<string> {
  const create = (email?: string) => call(env, f, "POST", "/v1/checkouts/", {
    products: [productFor(env, a.plan, a.interval)],
    external_customer_id: a.userId,
    ...(email ? { customer_email: email } : {}),
    metadata: { org_id: a.orgId },
    success_url: `${a.returnUrl}?checkout=done`,
    return_url: a.returnUrl,
  });
  // Polar refuses addresses it can't deliver to; without one, its checkout page asks the buyer.
  const r = (await create(a.email).catch((e: unknown) => {
    if (a.email && e instanceof PolarError && e.status === 422 && e.detail.includes("customer_email")) return create();
    throw e;
  })) as { url?: unknown };
  return httpsUrl(r.url);
}

export async function portalUrl(env: PolarEnv, f: Fetch, userId: string, returnUrl: string): Promise<string> {
  const r = (await call(env, f, "POST", "/v1/customer-sessions/", { external_customer_id: userId, return_url: returnUrl })) as { customer_portal_url?: unknown };
  return httpsUrl(r.customer_portal_url);
}

/** Upgrades are charged right away for the rest of the period; downgrades start when the paid period ends. */
export async function changePlan(env: PolarEnv, f: Fetch, subscriptionId: string, plan: PaidPlan, interval: Interval, upgrade: boolean): Promise<PolarSubscription | null> {
  const r = await call(env, f, "PATCH", `/v1/subscriptions/${encodeURIComponent(subscriptionId)}`, { product_id: productFor(env, plan, interval), proration_behavior: upgrade ? "invoice" : "next_period" });
  return readSubscription(env, r);
}

export async function listSubscriptions(env: PolarEnv, f: Fetch, orgId: string, userId: string): Promise<PolarSubscription[]> {
  const r = (await call(env, f, "GET", `/v1/subscriptions/?external_customer_id=${encodeURIComponent(userId)}&limit=100`)) as { items?: unknown[] };
  return (r.items ?? []).map((s) => readSubscription(env, s)).filter((s): s is PolarSubscription => s !== null && s.orgId === orgId);
}

export type PolarSubscription = { id: string; orgId: string; payer: string | null; plan: PaidPlan; interval: Interval; status: string; periodEnd: string | null; cancelAtPeriodEnd: boolean; modifiedAt: string; scheduled: ScheduledChange | null };
/** A move to another plan that Polar makes when the paid period ends. */
export type ScheduledChange = { plan: PaidPlan; interval: Interval; at: string };

/** The parts of a Polar subscription we use. Null when it isn't one of our products or names no organization. */
export function readSubscription(env: PolarEnv, raw: unknown): PolarSubscription | null {
  const s = raw as Record<string, unknown> | null;
  if (!s || typeof s !== "object" || typeof s.id !== "string" || typeof s.status !== "string") return null;
  const p = planForProduct(env, s.product_id);
  // Metadata is set by our server when the checkout is created; customers can't change it.
  const orgId = (s.metadata as { org_id?: unknown } | undefined)?.org_id;
  const payer = (s.customer as { external_id?: unknown } | undefined)?.external_id;
  if (!p || !isUuid(orgId)) return null;
  const date = (v: unknown) => (typeof v === "string" && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null);
  const next = s.pending_update as { product_id?: unknown; applies_at?: unknown } | null | undefined;
  const to = next ? planForProduct(env, next.product_id) : null;
  const at = date(next?.applies_at) ?? date(s.current_period_end);
  return { scheduled: to && at ? { ...to, at } : null, id: s.id, orgId, payer: isUuid(payer) ? payer : null, ...p, status: s.status, periodEnd: date(s.current_period_end), cancelAtPeriodEnd: s.cancel_at_period_end === true, modifiedAt: date(s.modified_at) ?? date(s.created_at) ?? new Date(0).toISOString() };
}
