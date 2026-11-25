import type { Metadata } from "next";
import { getAiQuota, getOrg, requireUser } from "@/lib/data";
import { getEntitlements } from "@/lib/billing/data";
import { listSubscriptions, type ScheduledChange } from "@/lib/billing/polar";
import { billingDeps } from "@/lib/billing/server";
import { syncOrg } from "@/lib/billing/service";
import { PLANS, plan as planOf } from "@/lib/plans";
import { PlanPicker, PortalButton } from "@/components/dashboard/plan-forms";

export const metadata: Metadata = { title: "Plan & billing" };

const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

export default async function BillingPage({ params, searchParams }: { params: Promise<{ org: string }>; searchParams: Promise<{ checkout?: string }> }) {
  const [{ org: slug }, { checkout }] = await Promise.all([params, searchParams]);
  const org = await getOrg(slug);
  const { user } = await requireUser();
  const deps = billingDeps();
  // Back from checkout: ask the payment service now instead of waiting for its notice.
  if (checkout === "done" && deps && org.role === "owner") {
    try {
      await syncOrg(deps, fetch, org.id, user.id);
    } catch (e) {
      console.error("sync after checkout", (e as Error).message);
    }
  }
  const [e, ai] = await Promise.all([getEntitlements(org.id), getAiQuota(org.id)]);
  const sub = e.subscription;
  const paying = !!sub && ["active", "trialing", "past_due"].includes(sub.status);
  // A scheduled change only lives at Polar, and only the payer can see or cancel it there.
  let scheduled: ScheduledChange | null = null;
  if (paying && !sub!.cancelAtPeriodEnd && sub!.mine && deps) {
    try {
      scheduled = (await listSubscriptions(deps.env, fetch, org.id, user.id)).find((s) => s.id === sub!.id)?.scheduled ?? null;
    } catch (err) {
      console.error("scheduled change", (err as Error).message);
    }
  }
  const nextName = scheduled && `${planOf(scheduled.plan).name} (${scheduled.interval === "year" ? "yearly" : "monthly"})`;
  const meters: [string, { limit: number | null; used: number }][] = [["Apps", e.apps], ["Team members", e.members], ["AI requests this month", { limit: ai?.limit ?? null, used: ai?.used ?? 0 }]];
  const has: [string, boolean, string][] = [["Store declaration comparison", e.storeComparison, "Pro"], ["Client reports with your branding", e.clientReports, "Agency"], ["Slack deadline alerts", e.slackAlerts, "Agency"]];

  return (
    <main className="mx-auto max-w-[960px] space-y-10 px-4 py-10 sm:px-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[30px] font-extrabold leading-none tracking-[-0.03em]">Plan &amp; billing</h1>
          <p className="mt-3 text-[15px] text-ink-2">
            <b className="text-ink">{org.name}</b> is on <b className="text-ink">{e.label}</b>
            {paying && sub!.periodEnd ? (sub!.cancelAtPeriodEnd ? `, until ${day(sub!.periodEnd)}.` : sub!.status === "past_due" ? "." : scheduled ? `. Changes to ${nextName} on ${day(scheduled.at)}.` : `. Renews ${day(sub!.periodEnd)}.`) : "."}
          </p>
        </div>
        {sub?.mine && org.role === "owner" && deps && <PortalButton org={slug} />}
      </header>

      {checkout === "done" && !paying && <p role="status" className="rounded-[6px] border border-amber bg-amber-tint p-4 text-[14.5px] text-amber-text">Thanks! Your payment is being confirmed. This page shows the new plan as soon as it is; reload in a moment.</p>}
      {sub?.status === "past_due" && <p role="alert" className="rounded-[6px] border border-red bg-red-tint p-4 text-[14.5px] text-red-text">The last payment didn&apos;t go through. {e.expiresAt ? `You keep ${e.label} until ${day(e.expiresAt)}. ` : ""}{sub.mine ? "Use “Manage billing” to update your card." : "Ask the owner who pays to update their card."}</p>}
      {paying && sub!.cancelAtPeriodEnd && <p role="status" className="rounded-[6px] border border-amber bg-amber-tint p-4 text-[14.5px] text-amber-text">The subscription is canceled. Afterwards you&apos;re on Free: nothing is deleted, but only your oldest app accepts new scans.</p>}
      {scheduled && <p role="status" className="rounded-[6px] border border-amber bg-amber-tint p-4 text-[14.5px] text-amber-text">You keep {e.label} until {day(scheduled.at)}, then move to {nextName}. To stay on {e.label}, choose “Manage billing” and cancel the change.</p>}
      {e.apps.limit !== null && e.apps.used > e.apps.limit && <p role="alert" className="rounded-[6px] border border-amber bg-amber-tint p-4 text-[14.5px] text-amber-text">You have {e.apps.used} apps and {e.label} includes {e.apps.limit}. Only the oldest {e.apps.limit === 1 ? "one accepts" : `${e.apps.limit} accept`} new scans. Old scans stay readable.</p>}

      <section aria-labelledby="usage-h">
        <h2 id="usage-h" className="text-[18px] font-bold">What you have</h2>
        <div className="mt-4 grid gap-px overflow-hidden rounded-[6px] border border-rule bg-rule sm:grid-cols-3">
          {meters.map(([name, m]) => (
            <div key={name} className="bg-sheet p-5">
              <p className="text-[14px] text-ink-2">{name}</p>
              <p className="mt-1"><b className="font-display text-[28px] font-extrabold tabular">{m.used}</b><span className="text-[14.5px] text-ink-2"> {m.limit === null ? "· unlimited" : `of ${m.limit}`}</span></p>
              {m.limit !== null && <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-paper-2"><div className={`h-full ${m.used > m.limit ? "bg-red" : "bg-violet"}`} style={{ width: `${Math.min(100, (m.used / m.limit) * 100)}%` }} /></div>}
            </div>
          ))}
        </div>
        <ul className="mt-4 grid gap-2 text-[14.5px] sm:grid-cols-3">
          {has.map(([name, on, from]) => <li key={name} className={on ? "text-green-text" : "text-ink-3"}>{on ? "✓" : "–"} {name}{on ? "" : ` (${from})`}</li>)}
        </ul>
      </section>

      <section aria-labelledby="plans-h">
        <h2 id="plans-h" className="text-[18px] font-bold">{paying ? "Change plan" : "Upgrade"}</h2>
        {org.role !== "owner" && <p className="mt-2 text-[14.5px] text-ink-2">Only an owner of {org.name} can change the plan.</p>}
        <div className="mt-4">
          <PlanPicker org={slug} plans={PLANS.filter((p) => p.id === "pro" || p.id === "agency")} current={{ plan: e.plan, interval: paying ? sub!.interval : null, paying, canceling: !!sub?.cancelAtPeriodEnd, scheduled: scheduled && { plan: scheduled.plan, interval: scheduled.interval }, canPay: org.role === "owner" && e.plan !== "enterprise", ready: !!deps }} />
        </div>
        <p className="mt-4 text-[13px] text-ink-3">Payments are handled by Polar, the seller of record. {planOf("free").name} stays free: unlimited local scans with the CLI and GitHub Action.</p>
      </section>
    </main>
  );
}
