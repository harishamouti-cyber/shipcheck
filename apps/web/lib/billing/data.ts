import "server-only";
import { cache } from "react";
import { requireUser } from "../data";
import type { Interval, PaidPlan, PlanId } from "../plans";

type Meter = { limit: number | null; used: number };
export type Entitlements = {
  plan: PlanId; label: string; apps: Meter; members: Meter;
  storeComparison: boolean; clientReports: boolean; slackAlerts: boolean; expiresAt: string | null;
  subscription: { id: string; mine: boolean; plan: PaidPlan; interval: Interval; status: string; periodEnd: string | null; cancelAtPeriodEnd: boolean } | null;
};

/** What this organization's plan includes right now and how much is used. */
export const getEntitlements = cache(async (orgId: string): Promise<Entitlements> => {
  const { supabase } = await requireUser();
  const { data, error } = await supabase.rpc("org_entitlements", { p_org: orgId });
  if (error || !data) throw new Error("Could not read this organization's plan");
  return data as Entitlements;
});
