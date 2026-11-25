"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getOrg, requireUser } from "../data";
import { appUrl } from "../env";
import { RANK, type Interval, type PaidPlan } from "../plans";
import { getEntitlements } from "./data";
import { changePlan, createCheckout, PolarError, portalUrl } from "./polar";
import { billingDeps } from "./server";
import { applySubscription } from "./service";

export type BillingState = { error?: string; ok?: string } | undefined;
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const NOT_READY = "Payments aren't switched on yet. Nothing was charged.";

/** Owners start, change and manage the subscription; Polar's own pages take the card. */
export async function startCheckout(_: BillingState, form: FormData): Promise<BillingState> {
  const { user } = await requireUser();
  const org = await getOrg(str(form, "org"));
  const plan = str(form, "plan") as PaidPlan;
  const interval = str(form, "interval") as Interval;
  if (!["pro", "agency"].includes(plan) || !["month", "year"].includes(interval)) return { error: "Choose a plan." };
  if (org.role !== "owner") return { error: "Only an owner can change the plan." };
  const d = billingDeps();
  if (!d) return { error: NOT_READY };
  const now = await getEntitlements(org.id);
  const back = `${appUrl()}/dashboard/${org.slug}/billing`;
  let to: string | null = null;
  try {
    const sub = now.subscription && ["active", "trialing", "past_due"].includes(now.subscription.status) ? now.subscription : null;
    if (!sub) to = await createCheckout(d.env, fetch, { orgId: org.id, userId: user.id, email: user.email, plan, interval, returnUrl: back });
    else if (!sub.mine) return { error: "Another owner pays for this plan. Ask them to change it." };
    else if (sub.status === "past_due") return { error: "The last payment didn't go through. Update your card with “Manage billing” first." };
    else if (sub.cancelAtPeriodEnd) return { error: "This subscription is set to end. Choose “Manage billing” and resume it, then change the plan." };
    else if (sub.plan === plan && sub.interval === interval) return { error: "You're already on this plan." };
    else {
      const upgrade = RANK[plan] > RANK[sub.plan] || (plan === sub.plan && interval === "year");
      const next = await changePlan(d.env, fetch, sub.id, plan, interval, upgrade);
      if (next && next.orgId === org.id) await applySubscription(d, `change:${next.id}:${next.modifiedAt}:${next.plan}`, next);
      revalidatePath("/dashboard", "layout");
      return { ok: upgrade ? "Plan changed. The new limits apply now." : "Your plan changes when the paid period ends. Until then you keep what you have." };
    }
  } catch (e) {
    if (e instanceof PolarError) return { error: e.message };
    console.error("checkout", e);
    return { error: "That didn't go through. Try again." };
  }
  redirect(to);
}

export async function openPortal(_: BillingState, form: FormData): Promise<BillingState> {
  const { user } = await requireUser();
  const org = await getOrg(str(form, "org"));
  if (org.role !== "owner") return { error: "Only an owner can manage billing." };
  const d = billingDeps();
  if (!d) return { error: NOT_READY };
  if (!(await getEntitlements(org.id)).subscription?.mine) return { error: "The owner who subscribed manages the card and the subscription." };
  let to: string;
  try {
    to = await portalUrl(d.env, fetch, user.id, `${appUrl()}/dashboard/${org.slug}/billing`);
  } catch (e) {
    return { error: e instanceof PolarError ? e.message : "Couldn't open billing. Try again." };
  }
  redirect(to);
}
