"use client";
import { useActionState, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/input";
import { openPortal, startCheckout, type BillingState } from "@/lib/billing/actions";
import { changeRole, removeApp, removeMember, saveBranding, saveSlack, type PlanState } from "@/lib/plan-actions";
import type { Interval, Plan } from "@/lib/plans";
import { cn } from "@/lib/utils";

function Note({ state }: { state: { error?: string; ok?: string } | undefined }) {
  if (state?.error) return <p role="alert" className="rounded-[6px] border border-red bg-red-tint px-3 py-2 text-[14px] text-red-text">{state.error}</p>;
  if (state?.ok) return <p role="status" className="text-[14px] text-green-text">{state.ok}</p>;
  return null;
}

export type Current = { plan: string; interval: Interval | null; paying: boolean; canceling: boolean; scheduled: { plan: string; interval: Interval } | null; canPay: boolean; ready: boolean };

/** Plan cards with a monthly / yearly switch. */
export function PlanPicker({ org, plans, current }: { org: string; plans: Plan[]; current: Current }) {
  const [interval, setInterval] = useState<Interval>(current.interval ?? "month");
  const [state, action, pending] = useActionState<BillingState, FormData>(startCheckout, undefined);
  const rank = (id: string) => ["free", "pro", "agency", "enterprise"].indexOf(id);
  return (
    <div className="space-y-4">
      <div role="group" aria-label="Billing period" className="inline-flex rounded-[8px] border border-rule bg-sheet p-1">
        {(["month", "year"] as const).map((i) => (
          <button key={i} type="button" aria-pressed={interval === i} onClick={() => setInterval(i)} className={cn("rounded-[6px] px-4 py-1.5 text-[14px] font-medium", interval === i ? "bg-ink text-white" : "text-ink-2 hover:text-ink")}>
            {i === "month" ? "Monthly" : "Yearly, save 17%"}
          </button>
        ))}
      </div>
      <Note state={state} />
      <div className="grid gap-4 md:grid-cols-2">
        {plans.map((p) => {
          const isCurrent = current.plan === p.id && (!current.paying || current.interval === interval);
          const isNext = current.scheduled?.plan === p.id && current.scheduled.interval === interval;
          const price = interval === "month" ? p.monthly! : p.yearly!;
          const label = !current.paying ? `Choose ${p.name}` : current.plan === p.id ? `Switch to ${interval === "year" ? "yearly" : "monthly"}` : rank(p.id) > rank(current.plan) ? `Upgrade to ${p.name}` : `Move down to ${p.name}`;
          const bill = interval === "month" ? `$${price} now, then $${price} every month` : `$${price * 12} now, then $${price * 12} every year`;
          return (
            <form key={p.id} action={action} className={cn("flex flex-col rounded-[6px] border bg-sheet p-6", isCurrent ? "border-violet" : "border-rule")}>
              <input type="hidden" name="org" value={org} />
              <input type="hidden" name="plan" value={p.id} />
              <input type="hidden" name="interval" value={interval} />
              <p className="flex items-baseline justify-between"><b className="text-[18px]">{p.name}</b>{isCurrent && <span className="font-mono text-[11px] font-semibold tracking-[0.08em] text-violet">YOUR PLAN</span>}{isNext && <span className="font-mono text-[11px] font-semibold tracking-[0.08em] text-amber-text">SCHEDULED</span>}</p>
              <p className="mt-3"><span className="font-display text-[44px] font-extrabold leading-none tracking-[-0.03em] tabular">${price}</span> <span className="text-[14px] text-ink-2">/ month{interval === "year" ? ", billed yearly" : ""}</span></p>
              <p className="mt-3 text-[14.5px] text-ink-2">{p.for}</p>
              <ul className="mt-4 flex-1 list-disc space-y-1.5 pl-5 text-[14.5px] text-ink-2">{p.features.map((f) => <li key={f}>{f}</li>)}</ul>
              {!isCurrent && current.canPay && !current.scheduled && (
                <>
                  <Button type="submit" className="mt-6" disabled={pending || !current.ready}>{pending && <Loader2 className="animate-spin" />}{label}</Button>
                  <p className="mt-2 text-[12.5px] text-ink-3">
                    {!current.ready ? "Payments aren't switched on yet." : !current.paying ? `${bill}. Any tax is shown before you pay. Cancel any time.` : rank(p.id) > rank(current.plan) || (p.id === current.plan && interval === "year") ? "Applies now. You're charged the difference for the rest of this period." : "Starts when your paid period ends."}
                  </p>
                </>
              )}
            </form>
          );
        })}
      </div>
    </div>
  );
}

export function PortalButton({ org }: { org: string }) {
  const [state, action, pending] = useActionState<BillingState, FormData>(openPortal, undefined);
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="org" value={org} />
      <Button type="submit" variant="outline" disabled={pending}>{pending && <Loader2 className="animate-spin" />}Manage billing</Button>
      <Note state={state} />
    </form>
  );
}

export function SlackForm({ org, replacing }: { org: string; replacing: boolean }) {
  const [state, action, pending] = useActionState<PlanState, FormData>(saveSlack, undefined);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="org" value={org} />
      <Label htmlFor="slack-url">{replacing ? "Replace the Slack webhook" : "Slack webhook address"}</Label>
      <div className="flex flex-col gap-3 sm:flex-row">
        <Input id="slack-url" name="url" type="url" required autoComplete="off" placeholder="https://hooks.slack.com/services/…" className="flex-1 font-mono text-[13.5px]" />
        <Button type="submit" variant="outline" disabled={pending}>{pending && <Loader2 className="animate-spin" />}Save and test</Button>
      </div>
      <p className="text-[13px] text-ink-3">In Slack: Apps → Incoming WebHooks → pick a channel → copy the address. It&apos;s stored encrypted.</p>
      <Note state={state} />
    </form>
  );
}

export function BrandingForm({ org, branding, fallbackName }: { org: string; branding: { display_name: string; accent: string; contact: string | null; logo: string | null } | null; fallbackName: string }) {
  const [state, action, pending] = useActionState<PlanState, FormData>(saveBranding, undefined);
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-2">
      <input type="hidden" name="org" value={org} />
      <div><Label htmlFor="b-name">Name on reports</Label><Input id="b-name" name="name" required maxLength={80} defaultValue={branding?.display_name ?? fallbackName} /></div>
      <div><Label htmlFor="b-contact">Contact line (optional)</Label><Input id="b-contact" name="contact" maxLength={120} defaultValue={branding?.contact ?? ""} placeholder="hello@studio.com" /></div>
      <div><Label htmlFor="b-logo">Logo (PNG, JPEG or WebP, up to 200 KB)</Label><input id="b-logo" name="logo" type="file" accept="image/png,image/jpeg,image/webp" className="block w-full text-[14px]" /></div>
      <div><Label htmlFor="b-accent">Color</Label><input id="b-accent" name="accent" type="color" defaultValue={branding?.accent ?? "#15171a"} className="h-10 w-20 rounded-[7px] border border-rule bg-sheet p-1" /></div>
      {branding?.logo && (
        <div className="flex items-center gap-4 sm:col-span-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={branding.logo} alt="Current logo" className="max-h-12 max-w-[180px] object-contain" />
          <label className="flex items-center gap-2 text-[14px]"><input type="checkbox" name="removeLogo" /> Remove the logo</label>
        </div>
      )}
      <div className="space-y-3 sm:col-span-2"><Button type="submit" disabled={pending}>{pending && <Loader2 className="animate-spin" />}Save branding</Button><Note state={state} /></div>
    </form>
  );
}

export function MemberControls({ org, userId, email, role, canOwner }: { org: string; userId: string; email: string; role: string; canOwner: boolean }) {
  const [a, changeAction, changing] = useActionState<PlanState, FormData>(changeRole, undefined);
  const [b, removeAction, removing] = useActionState<PlanState, FormData>(removeMember, undefined);
  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex gap-2">
        <form action={changeAction} className="flex gap-2">
          <input type="hidden" name="org" value={org} /><input type="hidden" name="userId" value={userId} />
          <Select name="role" key={role} defaultValue={role} aria-label={`Role of ${email}`} className="h-8 w-28 text-[14px]">
            <option value="member">Member</option><option value="admin">Admin</option>{canOwner && <option value="owner">Owner</option>}
          </Select>
          <Button type="submit" size="sm" variant="outline" disabled={changing}>Change</Button>
        </form>
        <form action={removeAction}>
          <input type="hidden" name="org" value={org} /><input type="hidden" name="userId" value={userId} />
          <Button type="submit" size="sm" variant="danger" disabled={removing} aria-label={`Remove ${email}`}>Remove</Button>
        </form>
      </div>
      <Note state={a?.error ? a : b} />
    </div>
  );
}

export function RemoveAppForm({ org, appId, bundleId }: { org: string; appId: string; bundleId: string }) {
  const [state, action, pending] = useActionState<PlanState, FormData>(removeApp, undefined);
  return (
    <details className="mt-10 rounded-[6px] border border-rule bg-sheet">
      <summary className="cursor-pointer px-5 py-3 text-[14.5px] font-medium text-ink-2">Remove this app</summary>
      <form action={action} className="space-y-3 border-t border-rule p-5">
        <input type="hidden" name="org" value={org} /><input type="hidden" name="appId" value={appId} />
        <p className="text-[14.5px]">This deletes the app and all its scans for good. Type <code className="font-mono">{bundleId}</code> to confirm.</p>
        <div className="flex flex-col gap-3 sm:flex-row"><Input name="confirm" required autoComplete="off" aria-label="Type the app ID to confirm" className="font-mono text-[14px]" /><Button type="submit" variant="danger" disabled={pending}>Delete app</Button></div>
        <Note state={state} />
      </form>
    </details>
  );
}
