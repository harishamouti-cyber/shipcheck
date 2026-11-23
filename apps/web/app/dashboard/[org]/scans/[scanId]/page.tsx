import type { Metadata } from "next";
import Link from "next/link";
import { ArrowDownRight, ArrowUpRight, ChevronRight, CircleAlert, FileText } from "lucide-react";
import { getOrg, getScan, listRejections, safeHttpsUrl, type FindingRow, type Severity } from "@/lib/data";
import { getScanOutcome } from "@/lib/learning/data";
import { OutcomeForm } from "@/components/dashboard/outcome-form";
import { DISTRIBUTION_LABEL, INPUT_LABEL, PLATFORM_LABEL, SOURCE_LABEL, fullDate } from "@/lib/format";
import { ControlStrip, RegMark, SEVERITY, SeverityMark, VerdictStamp } from "@/components/proof/marks";
import { Score } from "@/components/dashboard/score";
import { cn } from "@/lib/utils";
import { ExplainFinding } from "@/components/dashboard/explain";
import { DeclarationCheck } from "@/components/dashboard/declaration-check";
import { getLatestDeclaration, getScanDataUse } from "@/lib/store/data";
import { NO_DECLARATION, compareDeclaration, summarize } from "@shipcheck/core";
import { rowToDeclaration } from "@/lib/store/declarations";

export const metadata: Metadata = { title: "Scan" };

const ORDER: Severity[] = ["blocker", "warning", "info"];
const HEADINGS = { blocker: "Blockers", warning: "Warnings", info: "Info" } as const;
const BLURB = {
  blocker: "The store will reject the build or block the update until these are fixed.",
  warning: "Likely to draw a rejection or a Play Console declaration request.",
  info: "Won't block review, but worth handling before you submit.",
} as const;

export default async function ScanPage({ params }: { params: Promise<{ org: string; scanId: string }> }) {
  const { org: slug, scanId } = await params;
  const org = await getOrg(slug);
  const [{ scan, app, findings, previousScore }, outcome, rejections] = await Promise.all([
    getScan(org.id, scanId),
    getScanOutcome(scanId),
    listRejections(org.id),
  ]);
  const [dataUse, declaration] = await Promise.all([
    getScanDataUse(scan.id),
    getLatestDeclaration(app.id, app.platform === "android" ? "google_play" : "app_store"),
  ]);
  // The "not compared" note is replaced by the live comparison below.
  const hidden = new Set<string>(Object.values(NO_DECLARATION));
  const notAudited = scan.not_audited.filter((n) => !hidden.has(n));
  // Declaration mismatches are worked out live (the declaration can change after the scan).
  const declMismatches = scan.distribution !== "direct" && dataUse && declaration ? compareDeclaration(dataUse, rowToDeclaration(declaration)) : [];
  const declBlockers = declMismatches.filter((m) => m.severity === "blocker").length;
  // Score and stamp include them, scored exactly like any other finding.
  const shown = declMismatches.length
    ? summarize([...findings, ...declMismatches].map((f) => ({ ruleId: "", severity: f.severity, confidence: f.confidence, message: "", evidence: [] })))
    : { score: scan.score, verdict: scan.verdict };
  const delta = previousScore === null || declMismatches.length ? null : scan.score - previousScore;
  const groups = ORDER.map((sev) => ({ sev, items: findings.filter((f) => f.severity === sev) })).filter((g) => g.items.length);

  const meta: [string, React.ReactNode][] = [
    ["Source", `${SOURCE_LABEL[scan.source]}${scan.pr_number ? ` · PR ${scan.pr_number}` : ""}`],
    ["Commit", scan.commit_sha ? <code className="font-mono">{scan.commit_sha.slice(0, 12)}</code> : "—"],
    ["Branch", scan.branch ?? "—"],
    ["Repository", scan.repo ?? "—"],
    ["Build", [scan.input_kind ? INPUT_LABEL[scan.input_kind] ?? scan.input_kind : null, scan.framework !== "native" ? scan.framework : null, scan.module].filter(Boolean).join(" · ") || "—"],
    ...(app.platform === "macos" ? [["Rules for", DISTRIBUTION_LABEL[scan.distribution ?? "app-store"] ?? "Mac App Store"] as [string, React.ReactNode]] : []),
    ["App version", scan.app_version ?? "—"],
    ["Scanned", fullDate(scan.scanned_at)],
    ["ShipCheck", scan.tool_version ? `v${scan.tool_version}` : "—"],
  ];

  return (
    <main className="mx-auto max-w-[1280px] px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Breadcrumb" className="flex min-w-0 flex-wrap items-center gap-1.5 text-[14px] text-ink-2">
          <Link href={`/dashboard/${slug}`} className="hover:text-ink">Apps</Link>
          <ChevronRight className="size-3.5" />
          <Link href={`/dashboard/${slug}/apps/${app.id}`} className="hover:text-ink [overflow-wrap:anywhere]">{app.name}</Link>
          <ChevronRight className="size-3.5" />
          <span className="text-ink">Scan {scan.id.slice(0, 8)}</span>
        </nav>
        <Link href={`/dashboard/${slug}/scans/${scan.id}/report`} className="inline-flex h-9 items-center gap-1.5 rounded-[6px] border border-ink bg-sheet px-3 text-[14px] font-medium hover:bg-paper-2">
          <FileText className="size-4" /> Client report
        </Link>
      </div>

      {/* the proof's job ticket */}
      <section className="mt-5 overflow-hidden rounded-[6px] border border-ink bg-sheet">
        <div className="flex items-center justify-between gap-4 border-b border-ink px-5 py-2.5">
          <span className="flex items-center gap-2 font-mono text-[11px] font-semibold tracking-[0.08em] text-ink-2">
            <RegMark className="size-4 text-ink" /> PROOF · {PLATFORM_LABEL[app.platform].toUpperCase()} · {app.bundle_id}
          </span>
          <ControlStrip className="hidden sm:flex" />
        </div>
        <div className="grid gap-8 p-5 sm:p-7 lg:grid-cols-[1fr_auto]">
          <div className="min-w-0">
            {/* Uploaded apps are named by bundle id, which has no spaces: let it wrap on phones. */}
            <h1 className="font-display text-[36px] font-extrabold leading-none tracking-[-0.03em] [overflow-wrap:anywhere]">{app.name}</h1>
            <dl className="mt-6 grid grid-cols-2 gap-x-8 gap-y-3 text-[14px] sm:grid-cols-4">
              {meta.map(([k, v]) => (
                <div key={k} className="min-w-0">
                  <dt className="font-mono text-[10.5px] font-semibold tracking-[0.1em] text-ink-3 uppercase">{k}</dt>
                  <dd className="mt-0.5 truncate text-ink">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="flex flex-wrap items-center gap-x-8 gap-y-4 lg:flex-col lg:flex-nowrap lg:items-end lg:gap-4">
            <VerdictStamp
              verdict={shown.verdict}
              detail={`${scan.blocker_count + declBlockers} BLOCKERS · ${scan.warning_count + declMismatches.length - declBlockers} WARNINGS`}
            />
            <div className="text-right">
              <p className="font-mono text-[10.5px] font-semibold tracking-[0.1em] text-ink-3">SHIP SCORE</p>
              <p className="flex items-baseline justify-end gap-2">
                <Score value={shown.score} className="text-[56px] leading-none" />
                <span className="text-[15px] text-ink-3">/100</span>
              </p>
              {delta !== null && delta !== 0 && (
                <p className={cn("mt-1 inline-flex items-center gap-0.5 font-mono text-[12.5px]", delta > 0 ? "text-green-text" : "text-red-text")}>
                  {delta > 0 ? <ArrowUpRight className="size-3.5" /> : <ArrowDownRight className="size-3.5" />}
                  {delta > 0 ? "+" : ""}
                  {delta} since the previous scan
                </p>
              )}
            </div>
          </div>
        </div>
      </section>

      {notAudited.length > 0 && (
        <section className="mt-5 flex gap-3 rounded-[6px] border border-amber bg-amber-tint p-4 text-[14.5px]">
          <CircleAlert className="mt-0.5 size-4 shrink-0 text-amber-text" />
          <div>
            <p className="font-bold text-amber-text">Not checked in this scan</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-ink-2">
              {notAudited.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          </div>
        </section>
      )}

      {/* Apps shipped outside the Mac App Store have no App Store privacy label to compare. */}
      {scan.distribution !== "direct" && <DeclarationCheck slug={slug} app={app} dataUse={dataUse} declaration={declaration} />}

      {/* jump bar */}
      {groups.length > 0 && (
        <nav aria-label="Findings by severity" className="sticky top-14 z-20 -mx-4 mt-8 flex gap-2 border-b border-rule bg-paper/95 px-4 py-3 backdrop-blur-sm sm:-mx-6 sm:px-6">
          {groups.map((g) => (
            <a key={g.sev} href={`#${g.sev}`} className={cn("inline-flex h-8 items-center gap-2 rounded-[6px] border border-rule bg-sheet px-3 text-[14px] font-medium hover:border-ink")}>
              <SeverityMark severity={g.sev} className="size-3.5" /> {HEADINGS[g.sev]}
              <span className="font-mono text-[12.5px] text-ink-2 tabular">{g.items.length}</span>
            </a>
          ))}
        </nav>
      )}

      {groups.length === 0 ? (
        <section className="mt-8 rounded-[6px] border border-green bg-green-tint p-8 text-center">
          {declMismatches.length ? (
            <>
              <p className="font-display text-[28px] font-extrabold tracking-[-0.02em] text-green-text">The build itself is clean.</p>
              <p className="mt-2 text-[15px] text-ink-2">Every code rule passed. Fix the store declaration above before you submit.</p>
            </>
          ) : (
            <>
              <p className="font-display text-[28px] font-extrabold tracking-[-0.02em] text-green-text">No findings. Passed for press.</p>
              <p className="mt-2 text-[15px] text-ink-2">Every rule that applies to this build passed. Review the list above for anything ShipCheck couldn&apos;t check.</p>
            </>
          )}
        </section>
      ) : (
        groups.map((g) => (
          <section key={g.sev} id={g.sev} className="mt-10 scroll-mt-32" aria-labelledby={`${g.sev}-h`}>
            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <h2 id={`${g.sev}-h`} className="flex items-center gap-2.5 text-[22px] font-bold">
                <SeverityMark severity={g.sev} className="size-5" /> {HEADINGS[g.sev]}
                <span className="font-mono text-[15px] font-normal text-ink-3">{g.items.length}</span>
              </h2>
              <p className="text-[14.5px] text-ink-2">{BLURB[g.sev]}</p>
            </div>
            <ol className="mt-4 space-y-3">
              {g.items.map((f, i) => (
                <FindingNote key={f.id} f={f} anchor={`${f.rule_id}-${i + 1}`} />
              ))}
            </ol>
          </section>
        ))
      )}

      <section className="mt-14 rounded-[6px] border border-rule bg-sheet p-5 sm:p-6" aria-labelledby="outcome-h">
        <h2 id="outcome-h" className="text-[18px] font-bold">What did the store decide?</h2>
        <p className="mt-1 mb-4 max-w-[70ch] text-[14.5px] text-ink-2">
          Tell us once you hear back from App Review or Google Play. It feeds the public &ldquo;caught X of the last Y real rejections&rdquo; number and shows the rules team what to add.
        </p>
        <OutcomeForm
          scanId={scan.id}
          slug={slug}
          existing={outcome}
          hasFindings={findings.length > 0}
          rejections={rejections
            .filter((r) => r.app_id === null || r.app_id === app.id)
            .map((r) => ({ id: r.id, label: `${new Date(r.created_at).toLocaleDateString("en", { month: "short", day: "numeric" })} · ${[...r.guidelines, ...r.store_codes].join(", ") || "no code"} · ${r.summary.slice(0, 60)}` }))}
        />
      </section>

      <p className="mt-10 flex items-center gap-2 border-t border-rule pt-5 text-[13.5px] text-ink-2">
        <RegMark className="size-4" /> ShipCheck reduces rejection risk. It can&apos;t guarantee approval.
      </p>
    </main>
  );
}

/** One finding as a proofreader's note: margin mark, leader to the evidence, rule, fix, source. */
function FindingNote({ f, anchor }: { f: FindingRow; anchor: string }) {
  const s = SEVERITY[f.severity];
  const url = safeHttpsUrl(f.source_url);
  const evidence = f.evidence.length ? f.evidence : f.file ? [{ file: f.file, line: f.line ?? undefined }] : [];
  return (
    <li id={anchor} className="group scroll-mt-32 rounded-[6px] border border-rule bg-sheet target:border-ink target:shadow-[0_0_0_3px_rgba(91,63,217,.18)]">
      <div className="grid grid-cols-[2.25rem_1fr] gap-x-2 p-4 sm:grid-cols-[2.75rem_1fr] sm:p-5">
        {/* margin: the mark and its leader line down to the evidence */}
        <div className="flex flex-col items-center pt-0.5" aria-hidden>
          <SeverityMark severity={f.severity} className="size-5" />
          <span className="mt-1.5 w-0.5 flex-1 rounded-full" style={{ background: s.color, opacity: f.severity === "blocker" ? 1 : 0.6 }} />
        </div>
        <div className="min-w-0 [overflow-wrap:anywhere]">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <a href={`#${anchor}`} className={cn("font-mono text-[12.5px] font-semibold tracking-[0.03em] hover:underline", s.text)}>
              {f.rule_id}
            </a>
            <span
              className={cn(
                "rounded-[4px] px-1.5 py-0.5 font-mono text-[10.5px] font-semibold tracking-[0.08em] uppercase",
                f.confidence === "certain" ? "bg-ink text-white" : "border border-ink-3 text-ink-2",
              )}
              title={f.confidence === "certain" ? "The build proves this." : "Inferred from the build; check before acting."}
            >
              {f.confidence}
            </span>
            {f.store_codes.map((c) => (
              <span key={c} className="rounded-[4px] bg-paper-2 px-1.5 py-0.5 font-mono text-[11px] text-ink">
                {c}
              </span>
            ))}
          </div>
          <h3 className="mt-2 text-[16px] font-bold leading-snug">{f.title ?? f.rule_id}</h3>
          <p className="mt-1 max-w-[75ch] text-[15px] leading-relaxed text-ink">{f.message}</p>

          {evidence.length > 0 && (
            <ul className="mt-3 space-y-1.5" aria-label="Evidence">
              {evidence.map((e, i) => (
                <li key={i} className={cn("flex min-w-0 flex-wrap items-baseline gap-x-3 rounded-[4px] px-2.5 py-1.5 font-mono text-[13px]", s.tint)}>
                  <span className="font-semibold text-ink">
                    {e.file ?? "build"}
                    {e.line ? <span className={s.text}>:{e.line}</span> : null}
                  </span>
                  {e.detail && <span className="min-w-0 break-words text-ink-2">{e.detail}</span>}
                </li>
              ))}
            </ul>
          )}

          {f.fix && (
            <p className="mt-3 max-w-[75ch] text-[14.5px] leading-relaxed text-ink-2">
              <span className="font-bold text-ink">Fix · </span>
              {f.fix}
            </p>
          )}
          <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13.5px] text-ink-2">
            {f.guideline && <span>{f.guideline}</span>}
            {url && (
              <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-violet hover:underline">
                Official guideline <ArrowUpRight className="size-3.5" />
              </a>
            )}
          </p>
          <ExplainFinding findingId={f.id} />
        </div>
      </div>
    </li>
  );
}
