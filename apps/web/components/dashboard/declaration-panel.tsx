import Link from "next/link";
import { APPLE_DATA_TYPES, appleLabel, playLabel } from "@shipcheck/core";
import type { AppRow, Org } from "@/lib/data";
import type { DeclarationRow } from "@/lib/store/declarations";
import type { ConnectionRow } from "@/lib/store/data";
import { fullDate, timeAgo } from "@/lib/format";
import { DataSafetyUpload, LookupAppleApp, PrivacyLabelForm } from "./store-forms";
import { cn } from "@/lib/utils";

const SOURCE = { manual: "ticked in ShipCheck", csv: "Play Console CSV", asc: "App Store Connect" } as const;

/** What this app declared to its store, and the form to change it. Lives on the app page. */
export function DeclarationPanel({
  org,
  app,
  declaration,
  asc,
  latest,
}: {
  org: Org;
  app: AppRow;
  declaration: DeclarationRow | null;
  asc: ConnectionRow | undefined;
  /** The latest scan compared with this declaration (null when there's nothing to compare). */
  latest: { scanId: string; missing: number; blockers: number } | null;
}) {
  const apple = app.platform !== "android";
  const canUseKey = !!asc && asc.status === "connected" && (org.role === "owner" || org.role === "admin");
  const label = apple ? appleLabel : playLabel;
  const file = declaration?.details?.file;

  return (
    <section id="declaration" aria-labelledby="decl-h" className="mt-10 scroll-mt-20 rounded-[6px] border border-rule bg-sheet">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-rule px-5 py-3">
        <h2 id="decl-h" className="text-[18px] font-bold">{apple ? "App Store privacy label" : "Google Play Data safety form"}</h2>
        <span className="font-mono text-[11px] font-semibold tracking-[0.08em] text-ink-3 uppercase">
          Compared on every scan · rule {apple ? "IOS-PRIV-005" : "AND-DS-001"}
        </span>
      </div>

      <div className="space-y-5 p-5">
        {declaration ? (
          <div>
            <p className="text-[14.5px]">
              <b>{declaration.collects_data ? `${declaration.data_types.length} data type${declaration.data_types.length === 1 ? "" : "s"} declared` : apple ? "Data Not Collected" : "No data collected or shared"}</b>
              <span className="text-ink-2">
                {" "}· {SOURCE[declaration.source]}
                {file ? ` (${file})` : ""} · <span title={fullDate(declaration.created_at)}>{timeAgo(declaration.created_at)}</span>
              </span>
            </p>
            {declaration.collects_data && (
              <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Declared data types">
                {declaration.data_types.map((t) => (
                  <li key={t} className="rounded-[4px] border border-rule bg-paper px-2 py-0.5 text-[13px]">
                    {label(t)}
                    {declaration.details?.shared?.includes(t) && <span className="ml-1 font-mono text-[10.5px] text-ink-3">SHARED</span>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <p className="max-w-[68ch] text-[14.5px] text-ink-2">
            Nothing declared yet. Add what you told {apple ? "Apple" : "Google"} and every scan of this app will flag data the build collects but the{" "}
            {apple ? "label" : "form"} leaves out, one of the most common privacy rejections.
          </p>
        )}

        {latest && (
          <p className={cn("rounded-[6px] border px-3 py-2 text-[14px]", latest.missing ? "border-red bg-red-tint text-red-text" : "border-green bg-green-tint text-green-text")}>
            {latest.missing
              ? `The latest scan handles ${latest.missing} data type${latest.missing === 1 ? "" : "s"} this ${apple ? "label" : "form"} leaves out${latest.blockers ? ` (${latest.blockers} blocker${latest.blockers === 1 ? "" : "s"})` : ""}. `
              : "The latest scan matches this declaration. "}
            <Link href={`/dashboard/${org.slug}/scans/${latest.scanId}#declaration`} className="font-medium underline">
              {latest.missing ? "See what's missing" : "View scan"}
            </Link>
          </p>
        )}

        {apple ? (
          <>
            {canUseKey ? (
              <LookupAppleApp orgId={org.id} connectionId={asc!.id} bundleId={app.bundle_id} />
            ) : (
              <p className="text-[13.5px] text-ink-2">
                Apple has no API for privacy labels, so copy them from App Store Connect → your app → App Privacy.{" "}
                {!asc && (
                  <Link href={`/dashboard/${org.slug}/stores`} className="font-medium text-violet hover:underline">
                    Connect App Store Connect
                  </Link>
                )}
                {!asc && " to get a direct link."}
              </p>
            )}
            <PrivacyLabelForm
              orgId={org.id}
              appId={app.id}
              types={APPLE_DATA_TYPES.map((t) => ({ key: t.key, label: t.label, category: t.category }))}
              initial={declaration ? { collects: declaration.collects_data, keys: declaration.data_types } : null}
            />
          </>
        ) : (
          <DataSafetyUpload orgId={org.id} appId={app.id} />
        )}
      </div>
    </section>
  );
}
