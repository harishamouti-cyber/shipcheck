import type { Metadata } from "next";
import { getOrg, getSettings, requireUser } from "@/lib/data";
import { revokeApiToken } from "@/lib/actions";
import { appUrl } from "@/lib/env";
import { fullDate, timeAgo } from "@/lib/format";
import { AddMemberForm, CreateTokenForm } from "@/components/dashboard/forms";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Tokens & team" };

export default async function SettingsPage({ params }: { params: Promise<{ org: string }> }) {
  const { org: slug } = await params;
  const org = await getOrg(slug);
  const { user } = await requireUser();
  const { tokens, members } = await getSettings(org.id);
  const canManage = org.role === "owner" || org.role === "admin";

  return (
    <main className="mx-auto max-w-[960px] space-y-12 px-4 py-10 sm:px-6">
      <section aria-labelledby="tokens-h">
        <h1 id="tokens-h" className="font-display text-[30px] font-extrabold leading-none tracking-[-0.03em]">API tokens</h1>
        <p className="mt-3 max-w-[62ch] text-[15px] text-ink-2">
          The CLI and GitHub Action use a token to upload scan results to <b className="text-ink">{org.name}</b>. Store it as a CI secret
          (for example <code className="font-mono text-[13px]">SHIPCHECK_TOKEN</code>). Uploads contain findings only, never source code.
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
                <span className="font-mono text-[11px] font-semibold tracking-[0.08em] text-ink-2 uppercase">{m.role}</span>
              </li>
            ))}
          </ul>
          {canManage && (
            <div className="border-t border-rule p-5">
              <AddMemberForm orgId={org.id} canAddOwner={org.role === "owner"} />
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
