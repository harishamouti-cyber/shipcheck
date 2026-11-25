import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { compareDeclaration, mismatchFinding, NO_DECLARATION, summarize } from "@okayed/core";
import { getOrg, getScan, safeHttpsUrl, type Severity } from "@/lib/data";
import { DISTRIBUTION_LABEL, INPUT_LABEL, PLATFORM_LABEL, fullDate } from "@/lib/format";
import { SeverityMark, VerdictStamp } from "@/components/proof/marks";
import { Score } from "@/components/dashboard/score";
import { PrintButton } from "@/components/dashboard/print-button";
import { getLatestDeclaration, getScanDataUse } from "@/lib/store/data";
import { UpgradeNote } from "@/components/dashboard/upgrade-note";
import { getEntitlements } from "@/lib/billing/data";
import { getBranding } from "@/lib/branding";
import { rowToDeclaration } from "@/lib/store/declarations";

export const metadata: Metadata = { title: "Client report" };

const ORDER: Severity[] = ["blocker", "warning", "info"];
const HEADINGS = { blocker: "Must fix before submitting", warning: "Should fix: likely to draw a rejection", info: "Good to fix" } as const;

type Item = { key: string; severity: Severity; confidence: "certain" | "likely"; ruleId: string; title: string; message: string; where?: string; fix?: string | null; guideline?: string | null; url?: string | null };

/**
 * A plain, printable report an agency can send to its client: the org's name up front,
 * every finding in plain words with how to fix it, and the official source. Print → Save as PDF.
 */
export default async function ClientReport({ params }: { params: Promise<{ org: string; scanId: string }> }) {
  const { org: slug, scanId } = await params;
  const org = await getOrg(slug);
  if (!(await getEntitlements(org.id)).clientReports)
    return (
      <main className="mx-auto max-w-[860px] space-y-6 px-4 py-10 sm:px-6">
        <Link href={`/dashboard/${slug}/scans/${scanId}`} className="inline-flex items-center gap-1 text-[14px] text-ink-2 hover:text-ink"><ChevronLeft className="size-4" /> Back to the scan</Link>
        <UpgradeNote slug={slug} plan="Agency" title="Client reports are part of Agency" body="A clean PDF for your client with your logo and color: every finding in plain words, how to fix it, and the official source." />
      </main>
    );
  const { scan, app, findings } = await getScan(org.id, scanId);
  const [dataUse, declaration, brand] = await Promise.all([
    getScanDataUse(scan.id),
    getLatestDeclaration(app.id, app.platform === "android" ? "google_play" : "app_store"),
    getBranding(org.id),
  ]);
  const by = brand?.display_name ?? org.name;
  const decl = declaration ? rowToDeclaration(declaration) : null;
  const mismatches = scan.distribution !== "direct" && dataUse && decl ? compareDeclaration(dataUse, decl) : [];
  const items: Item[] = [
    ...findings.map((f) => ({
      key: String(f.id), severity: f.severity, confidence: f.confidence, ruleId: f.rule_id, title: f.title ?? f.rule_id, message: f.message,
      where: f.file ? `${f.file}${f.line ? `:${f.line}` : ""}` : undefined, fix: f.fix, guideline: f.guideline, url: safeHttpsUrl(f.source_url),
    })),
    ...mismatches.map((m, i) => {
      const f = mismatchFinding(m, decl!);
      const store = m.store === "app_store";
      return {
        key: `m${i}`, severity: f.severity, confidence: f.confidence, ruleId: store ? "IOS-PRIV-005" : "AND-DS-001",
        title: store ? "Missing from the App Store privacy label" : "Missing from the Play Data safety form", message: f.message,
        fix: store ? "Add this data type to the App Privacy section in App Store Connect." : "Add this data type to the Data safety form in Play Console.",
        guideline: store ? "Apple 5.1.1" : "Play: User Data policy", url: null,
      };
    }),
  ];
  const s = summarize(items.map((i) => ({ ruleId: i.ruleId, severity: i.severity, confidence: i.confidence, message: "", evidence: [] })));
  const hidden = new Set<string>(Object.values(NO_DECLARATION));
  const notChecked = scan.not_audited.filter((n) => !hidden.has(n));
  const store = app.platform === "android" ? "Google Play" : app.platform === "macos" && scan.distribution === "direct" ? "direct download (notarization)" : app.platform === "macos" ? "the Mac App Store" : "the App Store";
  const headline =
    s.blocker > 0
      ? `${s.blocker} ${s.blocker === 1 ? "issue" : "issues"} will stop ${app.platform === "macos" && scan.distribution === "direct" ? "this build from being notarized" : `this build from being accepted by ${store}`}. Fix ${s.blocker === 1 ? "it" : "them"} before submitting.`
      : s.warning > 0
        ? `No blocking issues. ${s.warning} ${s.warning === 1 ? "item is" : "items are"} likely to draw questions from review.`
        : "No issues found by the checks. Ready to submit.";

  return (
    <main className="mx-auto max-w-[860px] px-4 py-8 sm:px-6 print:max-w-none print:p-0">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href={`/dashboard/${slug}/scans/${scan.id}`} className="inline-flex items-center gap-1 text-[14px] text-ink-2 hover:text-ink">
          <ChevronLeft className="size-4" /> Back to the scan
        </Link>
        <PrintButton />
      </div>

      <article className="rounded-[6px] border border-ink bg-sheet p-6 sm:p-10 print:border-0 print:p-0" style={brand ? { borderTop: `6px solid ${brand.accent}` } : undefined}>
        {brand?.logo && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={brand.logo} alt={by} className="mb-6 max-h-16 max-w-[240px] object-contain" />
        )}
        <header className="flex flex-wrap items-start justify-between gap-6 border-b border-ink pb-6">
          <div className="min-w-0">
            <p className="font-mono text-[11px] font-semibold tracking-[0.12em] text-ink-3 uppercase">Pre-submission report · {by}</p>
            <h1 className="mt-2 font-display text-[34px] font-extrabold leading-[1.05] tracking-[-0.03em] [overflow-wrap:anywhere]">{app.name}</h1>
            <p className="mt-2 text-[14px] text-ink-2 [overflow-wrap:anywhere]">
              {PLATFORM_LABEL[app.platform]}
              {app.platform === "macos" ? ` · ${DISTRIBUTION_LABEL[scan.distribution ?? "app-store"]}` : ""} · <span className="font-mono text-[13px]">{app.bundle_id}</span>
              {scan.app_version ? ` · version ${scan.app_version}` : ""}
            </p>
            <p className="mt-1 text-[13.5px] text-ink-3">
              Checked {fullDate(scan.scanned_at)} · {scan.input_kind ? INPUT_LABEL[scan.input_kind] ?? scan.input_kind : "build"}
            </p>
          </div>
          <div className="flex items-center gap-6">
            <VerdictStamp verdict={s.verdict} detail={`${s.blocker} MUST FIX · ${s.warning} SHOULD FIX`} />
            <div className="text-right">
              <p className="font-mono text-[10.5px] font-semibold tracking-[0.1em] text-ink-3">SHIP SCORE</p>
              <p className="flex items-baseline justify-end gap-1.5">
                <Score value={s.score} className="text-[48px] leading-none" />
                <span className="text-[14px] text-ink-3">/100</span>
              </p>
            </div>
          </div>
        </header>

        <p className="mt-6 text-[17px] font-medium leading-snug">{headline}</p>

        {ORDER.map((sev) => {
          const list = items.filter((i) => i.severity === sev);
          if (!list.length) return null;
          return (
            <section key={sev} className="mt-8 break-inside-avoid-page">
              <h2 className="flex items-center gap-2 text-[18px] font-bold">
                <SeverityMark severity={sev} className="size-4" /> {HEADINGS[sev]} <span className="font-mono text-[13px] font-normal text-ink-3">({list.length})</span>
              </h2>
              <ol className="mt-3 divide-y divide-rule border-y border-rule">
                {list.map((i, n) => (
                  <li key={i.key} className="break-inside-avoid py-4">
                    <p className="text-[15.5px] font-bold">
                      {n + 1}. {i.title}
                      {i.confidence === "likely" && <span className="ml-2 align-middle font-mono text-[11px] font-semibold tracking-[0.06em] text-ink-3 uppercase">likely</span>}
                    </p>
                    <p className="mt-1 text-[14.5px] leading-relaxed text-ink-2">{i.message}</p>
                    {i.where && <p className="mt-1.5 font-mono text-[12.5px] text-ink-2 [overflow-wrap:anywhere]">Where: {i.where}</p>}
                    {i.fix && <p className="mt-2 text-[14.5px] leading-relaxed"><span className="font-bold">How to fix: </span>{i.fix}</p>}
                    <p className="mt-1.5 text-[12.5px] text-ink-3">
                      {i.ruleId}
                      {i.guideline ? ` · ${i.guideline}` : ""}
                      {i.url && (
                        <>
                          {" · "}
                          <a href={i.url} className="underline underline-offset-2">{i.url.replace(/^https:\/\//, "")}</a>
                        </>
                      )}
                    </p>
                  </li>
                ))}
              </ol>
            </section>
          );
        })}

        {notChecked.length > 0 && (
          <section className="mt-8 break-inside-avoid">
            <h2 className="text-[15px] font-bold">Not covered by this check</h2>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-[13.5px] text-ink-2">
              {notChecked.map((n) => <li key={n}>{n}</li>)}
            </ul>
          </section>
        )}

        <footer className="mt-10 border-t border-rule pt-4 text-[12px] leading-relaxed text-ink-3">
          Prepared by {by}.{brand?.contact ? ` ${brand.contact}.` : ""} Checked {brand ? "" : "with Okayed "}against the current App Store Review Guidelines and Google Play policies; each finding links to its official source.
          A clean report lowers the risk of rejection but can&rsquo;t guarantee approval.
        </footer>
      </article>
    </main>
  );
}
