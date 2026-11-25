import type { Metadata } from "next";
import { getAiQuota, getOrg, getSettings, requireUser } from "@/lib/data";
import { revokeApiToken } from "@/lib/actions";
import { appUrl } from "@/lib/env";
import { fullDate, timeAgo } from "@/lib/format";
import { AddMemberForm, CreateTokenForm } from "@/components/dashboard/forms";
import { BrandingForm, MemberControls, SlackForm } from "@/components/dashboard/plan-forms";
import { UpgradeNote } from "@/components/dashboard/upgrade-note";
import { getEntitlements } from "@/lib/billing/data";
import { getBranding, getSlackAlerts } from "@/lib/branding";
import { removeSlack } from "@/lib/plan-actions";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Tokens & team" };

export default async function SettingsPage({ params }: { params: Promise<{ org: string }> }) {
  const { org: slug } = await params;
  const org = await getOrg(slug);
  const { user } = await requireUser();
  const [{ tokens, members }, quota, ent, branding, slack] = await Promise.all([getSettings(org.id), getAiQuota(org.id), getEntitlements(org.id), getBranding(org.id), getSlackAlerts(org.id)]);
  const canManage = org.role === "owner" || org.role === "admin";

  return (
    <main className="mx-auto max-w-[960px] space-y-12 px-4 py-10 sm:px-6">
      <section aria-labelledby="tokens-h">
        <h1 id="tokens-h" className="font-display text-[30px] font-extrabold leading-none tracking-[-0.03em]">API tokens</h1>
        <p className="mt-3 max-w-[62ch] text-[15px] text-ink-2">
          The CLI and GitHub Action use a token to upload scan results to <b className="text-ink">{org.name}</b>. Store it as a CI secret
          (for example <code className="font-mono text-[13px]">OKAYED_TOKEN</code>). Uploads contain findings only, never source code.
        </p>
        {canManage ? (
          <>
            <div className="mt-6 rounded-[6px] border border-rule bg-sheet p-5">
              <CreateTokenForm orgId={org.id} apiUrl={appUrl()} />
            </div>
            {tokens.length > 0 && (
              <div className="relative mt-4 overflow-x-auto rounded-[6px] border border-rule bg-sheet">
                <table className="w-full min-w-[640px] text-left text-[14.5px]">
                  <thead>
                    <tr className="border-b border-rule font-mono text-[11px] tracking-[0.08em] text-ink-3 uppercase">
                      <th scope="col" className="px-5 py-3 font-semibold">Name</th>
                      <th scope="col" className="py-3 pr-4 font-semibold">Token</th>
                      <th scope="col" className="py-3 pr-4 font-semibold">Created</th>
                      <th scope="col" className="py-3 pr-4 font-semibold">Last used</th>
                      <th scope="col" className="py-3 pr-5"><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {tokens.map((t) => (
                      <tr key={t.id} className={`border-b border-rule last:border-0 ${t.revoked_at ? "text-ink-3" : ""}`}>
                        <td className="px-5 py-3 font-medium">{t.name}</td>
                        <td className="py-3 pr-4 font-mono text-[12.5px]">{t.token_prefix}…</td>
                        <td className="py-3 pr-4" title={fullDate(t.created_at)}>{timeAgo(t.created_at)}</td>
                        <td className="py-3 pr-4">{t.last_used_at ? timeAgo(t.last_used_at) : "Never"}</td>
                        <td className="py-3 pr-5 text-right">
                          {t.revoked_at ? (
                            <span className="font-mono text-[11px] tracking-[0.08em]">REVOKED</span>
                          ) : (
                            <form action={revokeApiToken}>
                              <input type="hidden" name="id" value={t.id} />
                              <Button type="submit" variant="danger" size="sm">Revoke</Button>
                            </form>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        ) : (
          <p className="mt-6 rounded-[6px] border border-rule bg-sheet p-5 text-[14.5px] text-ink-2">Ask an owner or admin of {org.name} for a token.</p>
        )}
      </section>

      {quota && (
        <section aria-labelledby="ai-h">
          <h2 id="ai-h" className="font-display text-[30px] font-extrabold leading-none tracking-[-0.03em]">AI usage</h2>
          <div className="mt-6 rounded-[6px] border border-rule bg-sheet p-5">
            <p className="flex items-baseline justify-between gap-4 text-[14.5px]">
              <span>
                <b className="font-display text-[28px] font-extrabold tabular">{quota.used}</b>
                <span className="text-ink-2"> {quota.limit !== null ? `of ${quota.limit}` : ""} AI requests this month</span>
              </span>
              <span className="font-mono text-[11px] font-semibold tracking-[0.08em] text-ink-2 uppercase">{quota.plan} plan</span>
            </p>
            {quota.limit !== null && (
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-paper-2" role="meter" aria-valuemin={0} aria-valuemax={quota.limit} aria-valuenow={quota.used} aria-label="AI requests used this month">
                <div className="h-full rounded-full bg-violet" style={{ width: `${Math.min(100, (quota.used / Math.max(quota.limit, 1)) * 100)}%` }} />
              </div>
            )}
            <p className="mt-3 text-[13px] text-ink-3">Explanations, rejection breakdowns and reply drafts each count once. Saved answers are free.</p>
          </div>
        </section>
      )}

      <section aria-labelledby="team-h">
        <h2 id="team-h" className="font-display text-[30px] font-extrabold leading-none tracking-[-0.03em]">Team</h2>
        <div className="mt-6 overflow-hidden rounded-[6px] border border-rule bg-sheet">
          <ul className="divide-y divide-rule">
            {members.map((m) => (
              <li key={m.user_id} className="flex items-center gap-4 px-5 py-3 text-[14.5px]">
                <span className="flex-1 truncate">
                  {m.email}
                  {m.user_id === user.id && <span className="ml-2 text-ink-3">(you)</span>}
                </span>
                {canManage && m.user_id !== user.id && (org.role === "owner" || m.role !== "owner") ? (
                  <MemberControls org={slug} userId={m.user_id} email={m.email} role={m.role} canOwner={org.role === "owner"} />
                ) : (
                  <span className="font-mono text-[11px] font-semibold tracking-[0.08em] text-ink-2 uppercase">{m.role}</span>
                )}
              </li>
            ))}
          </ul>
          {canManage && (
            <div className="border-t border-rule p-5">
              {ent.members.limit !== null && ent.members.used >= ent.members.limit ? (
                <UpgradeNote slug={slug} plan={ent.plan === "free" ? "Pro" : "Agency"} title={`${ent.label} includes ${ent.members.limit} team member${ent.members.limit === 1 ? "" : "s"}`} body={ent.plan === "free" ? "Pro includes 3, Agency is unlimited." : "Agency includes unlimited members."} className="border-0 p-0" />
              ) : (
                <AddMemberForm orgId={org.id} canAddOwner={org.role === "owner"} />
              )}
            </div>
          )}
        </div>
      </section>

      <section aria-labelledby="slack-h">
        <h2 id="slack-h" className="font-display text-[30px] font-extrabold leading-none tracking-[-0.03em]">Slack deadline alerts</h2>
        {!ent.slackAlerts ? (
          <UpgradeNote slug={slug} plan="Agency" className="mt-6" title="Slack alerts are part of Agency" body="A message 90, 30, 14, 7 and 1 days before a store date that one of your apps doesn't meet yet." />
        ) : (
          <div className="mt-6 space-y-5 rounded-[6px] border border-rule bg-sheet p-5">
            <p className="max-w-[62ch] text-[14.5px] text-ink-2">A message 90, 30, 14, 7 and 1 days before a store date that an app&apos;s latest scan doesn&apos;t meet, and on the day. Checked once a day.</p>
            {slack && (
              <div className="flex flex-wrap items-center justify-between gap-3 text-[14.5px]">
                <span><b>On</b> · <span className="font-mono text-[13px]">{slack.hint}</span> · {slack.last_sent_at ? `last alert ${timeAgo(slack.last_sent_at)}` : "no alert needed yet"}</span>
                {canManage && <form action={removeSlack}><input type="hidden" name="org" value={slug} /><Button type="submit" variant="danger" size="sm">Turn off</Button></form>}
              </div>
            )}
            {slack?.last_error && <p role="alert" className="rounded-[6px] border border-red bg-red-tint px-3 py-2 text-[14px] text-red-text">{slack.last_error}</p>}
            {canManage ? <SlackForm org={slug} replacing={!!slack} /> : <p className="text-[14px] text-ink-2">Only owners and admins can change this.</p>}
          </div>
        )}
      </section>

      <section aria-labelledby="brand-h">
        <h2 id="brand-h" className="font-display text-[30px] font-extrabold leading-none tracking-[-0.03em]">Client report branding</h2>
        {!ent.clientReports ? (
          <UpgradeNote slug={slug} plan="Agency" className="mt-6" title="Client reports are part of Agency" body="Send clients a PDF with your name, logo and color." />
        ) : (
          <div className="mt-6 rounded-[6px] border border-rule bg-sheet p-5">
            {canManage ? <BrandingForm org={slug} branding={branding} fallbackName={org.name} /> : <p className="text-[14px] text-ink-2">Only owners and admins can change this.</p>}
          </div>
        )}
      </section>
    </main>
  );
}
