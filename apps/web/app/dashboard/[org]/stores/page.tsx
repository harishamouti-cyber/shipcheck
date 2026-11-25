import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight, CircleAlert, CircleCheck, Lock } from "lucide-react";
import { getOrg, listApps } from "@/lib/data";
import { getStoreConnections } from "@/lib/store/data";
import { disconnectStore } from "@/lib/store/actions";
import { hasCredentialsKey } from "@/lib/store/crypto";
import { fullDate, timeAgo } from "@/lib/format";
import { CheckAppleButton, ConnectAppleForm } from "@/components/dashboard/store-forms";
import { UpgradeNote } from "@/components/dashboard/upgrade-note";
import { getEntitlements } from "@/lib/billing/data";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Store accounts" };

export default async function StoresPage({ params }: { params: Promise<{ org: string }> }) {
  const { org: slug } = await params;
  const org = await getOrg(slug);
  const [connections, apps, ent] = await Promise.all([getStoreConnections(org.id), listApps(org.id), getEntitlements(org.id)]);
  const asc = connections.find((c) => c.type === "asc");
  const canManage = org.role === "owner" || org.role === "admin";
  const serverReady = hasCredentialsKey();
  const androidApps = apps.filter((a) => a.platform === "android");

  return (
    <main className="mx-auto max-w-[960px] space-y-12 px-4 py-10 sm:px-6">
      <header>
        <h1 className="font-display text-[30px] font-extrabold leading-none tracking-[-0.03em]">Store accounts</h1>
        <p className="mt-3 max-w-[64ch] text-[15px] text-ink-2">
          Okayed compares what each build collects with what you declared to the store: the App Store privacy label and the Google Play
          Data safety form. It only ever reads. It never writes anything to Apple or Google.
        </p>
      </header>

      {!ent.storeComparison && (
        <UpgradeNote slug={slug} plan="Pro" title="Store comparison is part of Pro" body="Every scan is checked against your App Store privacy label and Google Play Data safety form." />
      )}

      {/* ------------------------------------------------ Apple */}
      <section aria-labelledby="apple-h" className="overflow-hidden rounded-[6px] border border-ink bg-sheet">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink px-5 py-3">
          <h2 id="apple-h" className="text-[18px] font-bold">App Store Connect</h2>
          {asc ? (
            asc.status === "connected" ? (
              <span className="inline-flex items-center gap-1.5 font-mono text-[11.5px] font-semibold tracking-[0.08em] text-green-text">
                <CircleCheck className="size-4" /> CONNECTED
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 font-mono text-[11.5px] font-semibold tracking-[0.08em] text-red-text">
                <CircleAlert className="size-4" /> NEEDS ATTENTION
              </span>
            )
          ) : (
            <span className="font-mono text-[11.5px] font-semibold tracking-[0.08em] text-ink-3">NOT CONNECTED</span>
          )}
        </div>

        <div className="space-y-5 p-5">
          <div className="rounded-[6px] border border-amber bg-amber-tint p-4 text-[14.5px]">
            <p className="font-bold text-amber-text">Apple&apos;s API can&apos;t read privacy labels</p>
            <p className="mt-1 text-ink-2">
              The official App Store Connect API has no endpoint for App Privacy details, so no tool can fetch your label with an API key. With
              a key connected, Okayed checks each app exists and links you straight to it in App Store Connect; you then tick the label&apos;s
              data types on the app&apos;s page (or upload fastlane&apos;s JSON). Without a key, everything else still works.
            </p>
          </div>

          {asc && (
            <dl className="grid grid-cols-2 gap-x-8 gap-y-3 text-[14px] sm:grid-cols-4">
              {[
                ["Key", <span key="k" className="font-mono">{asc.key_hint ?? "—"}</span>],
                ["Access", "Read-only"],
                ["Last checked", asc.last_checked_at ? <span key="t" title={fullDate(asc.last_checked_at)}>{timeAgo(asc.last_checked_at)}</span> : "—"],
                ["Connected", <span key="c" title={fullDate(asc.created_at)}>{timeAgo(asc.created_at)}</span>],
              ].map(([k, v]) => (
                <div key={String(k)}>
                  <dt className="font-mono text-[10.5px] font-semibold tracking-[0.1em] text-ink-3 uppercase">{k}</dt>
                  <dd className="mt-0.5">{v}</dd>
                </div>
              ))}
            </dl>
          )}
          {asc?.status === "error" && asc.last_error && (
            <p role="alert" className="rounded-[6px] border border-red bg-red-tint px-3 py-2 text-[14px] text-red-text">{asc.last_error}</p>
          )}

          {!ent.storeComparison ? null : !canManage ? (
            <p className="text-[14.5px] text-ink-2">Only owners and admins of {org.name} can connect or change the App Store Connect key.</p>
          ) : !serverReady ? (
            <p role="alert" className="rounded-[6px] border border-red bg-red-tint px-3 py-2 text-[14px] text-red-text">
              This server can&apos;t store keys yet: set <code className="font-mono">STORE_CREDENTIALS_KEY</code> (generate it with{" "}
              <code className="font-mono">openssl rand -base64 32</code>) and restart.
            </p>
          ) : (
            <>
              {asc && (
                <div className="flex flex-wrap items-start gap-3">
                  <CheckAppleButton orgId={org.id} connectionId={asc.id} />
                  <form action={disconnectStore}>
                    <input type="hidden" name="connectionId" value={asc.id} />
                    <Button type="submit" variant="danger" size="sm">Disconnect and delete key</Button>
                  </form>
                </div>
              )}
              <details className="group rounded-[6px] border border-rule" open={!asc}>
                <summary className="cursor-pointer list-none px-4 py-3 text-[14.5px] font-bold marker:hidden">
                  {asc ? "Replace the key" : "Connect a key"}
                  <span className="ml-2 font-normal text-ink-2">· about 3 minutes in App Store Connect</span>
                </summary>
                <div className="space-y-5 border-t border-rule p-4">
                  <ol className="list-decimal space-y-1.5 pl-5 text-[14.5px] text-ink-2">
                    <li>
                      In{" "}
                      <a href="https://appstoreconnect.apple.com/access/integrations/api" target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 font-medium text-violet hover:underline">
                        App Store Connect → Users and Access → Integrations <ArrowUpRight className="size-3.5" />
                      </a>
                      , create a <b className="text-ink">Team Key</b> with the <b className="text-ink">Developer</b> role (the lowest role that can list apps; Apple has no read-only role). Only the Account Holder or an Admin can do this.
                    </li>
                    <li>Download the .p8 file (Apple lets you download it once) and copy the Issuer ID and Key ID shown on that page.</li>
                    <li>Fill in the form below. Okayed only ever sends GET requests with it.</li>
                  </ol>
                  <ConnectAppleForm orgId={org.id} replacing={!!asc} />
                </div>
              </details>
              <p className="flex items-start gap-2 text-[13.5px] text-ink-2">
                <Lock className="mt-0.5 size-4 shrink-0 text-green-text" />
                The key is encrypted on our server (AES-256) before it&apos;s stored, kept where no one can read it back (not even you), and
                never sent to your browser. Revoke it in App Store Connect at any time.
              </p>
            </>
          )}
        </div>
      </section>

      {/* ------------------------------------------------ Google Play */}
      <section aria-labelledby="play-h" className="overflow-hidden rounded-[6px] border border-rule bg-sheet">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule px-5 py-3">
          <h2 id="play-h" className="text-[18px] font-bold">Google Play</h2>
          <span className="font-mono text-[11.5px] font-semibold tracking-[0.08em] text-ink-3">CSV UPLOAD · NO KEY NEEDED</span>
        </div>
        <div className="space-y-4 p-5 text-[14.5px]">
          <p className="max-w-[68ch] text-ink-2">
            Google&apos;s Play Developer API can only <i>write</i> the Data safety form, not read it, so Okayed doesn&apos;t ask for a Google
            key. Export the form instead: <b className="text-ink">Play Console → your app → App content → Data safety → Export to CSV</b>, then upload
            it on the app&apos;s page.
          </p>
          {androidApps.length > 0 ? (
            <ul className="divide-y divide-rule rounded-[6px] border border-rule">
              {androidApps.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                  <span className="min-w-0 truncate">
                    {a.name} <span className="font-mono text-[12.5px] text-ink-3">{a.bundle_id}</span>
                  </span>
                  <Link href={`/dashboard/${slug}/apps/${a.id}#declaration`} className="shrink-0 font-medium text-violet hover:underline">
                    Upload CSV
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-ink-3">No Android apps in {org.name} yet.</p>
          )}
        </div>
      </section>
    </main>
  );
}
