import { verifyWebhook } from "./webhook";
import { listSubscriptions, readSubscription, type Fetch, type PolarEnv, type PolarSubscription } from "./polar";

export type ServiceRpc = (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { code?: string; message: string } | null }>;
export type BillingDeps = { rpc: ServiceRpc; env: PolarEnv; serviceSecret: string };

export async function applySubscription(d: BillingDeps, eventId: string, s: PolarSubscription): Promise<string> {
  const { data, error } = await d.rpc("apply_subscription", {
    p_secret: d.serviceSecret, p_event_id: eventId, p_event_at: s.modifiedAt, p_org: s.orgId, p_subscription: s.id, p_payer: s.payer, p_plan: s.plan,
    p_interval: s.interval, p_status: s.status, p_period_end: s.periodEnd, p_cancel_at_period_end: s.cancelAtPeriodEnd,
  });
  if (error) throw new Error(`apply_subscription: ${error.message}`);
  return String(data);
}

/** POST /api/webhooks/polar. 2xx only once the change is saved, so Polar retries anything that failed. */
export async function handlePolarWebhook(req: Request, d: BillingDeps & { webhookSecret: string; now?: number }): Promise<Response> {
  const body = await req.text();
  if (body.length > 512 * 1024) return new Response("too large", { status: 413 });
  const v = verifyWebhook(body, req.headers, d.webhookSecret, d.now);
  if (!v.ok) return new Response(v.error, { status: 403 });
  let event: { type?: unknown; data?: unknown };
  try {
    event = JSON.parse(body) as typeof event;
  } catch {
    return new Response("bad json", { status: 400 });
  }
  if (typeof event.type !== "string" || !event.type.startsWith("subscription.")) return new Response("ignored", { status: 202 });
  const sub = readSubscription(d.env, event.data);
  if (!sub) return new Response("ignored", { status: 202 });
  // "revoked" means access ends now, whatever status the payload carries.
  if (event.type === "subscription.revoked" && ["active", "trialing", "past_due"].includes(sub.status)) sub.status = "canceled";
  return new Response(await applySubscription(d, v.id, sub), { status: 202 });
}

/** Ask Polar what this organization has now (after checkout, or when a renewal notice never came). */
export async function syncOrg(d: BillingDeps, f: Fetch, orgId: string, userId: string): Promise<void> {
  const subs = await listSubscriptions(d.env, f, orgId, userId);
  const live = ["active", "trialing", "past_due"];
  subs.sort((a, b) => Number(live.includes(b.status)) - Number(live.includes(a.status)) || b.modifiedAt.localeCompare(a.modifiedAt));
  if (subs[0]) await applySubscription(d, `sync:${subs[0].id}:${subs[0].modifiedAt}:${subs[0].status}`, subs[0]);
}
