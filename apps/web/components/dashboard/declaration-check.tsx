import Link from "next/link";
import { ArrowUpRight, CircleCheck } from "lucide-react";
import { BUILTIN_RULES, compareDeclaration, mismatchFinding, type DataUse } from "@shipcheck/core";
import type { AppRow } from "@/lib/data";
import { rowToDeclaration, type DeclarationRow } from "@/lib/store/declarations";
import { timeAgo } from "@/lib/format";
import { SEVERITY, SeverityMark } from "@/components/proof/marks";
import { cn } from "@/lib/utils";

const KIND = { "app-manifest": "privacy manifest", "sdk-manifest": "SDK privacy manifest", sdk: "SDK", permission: "permission" } as const;

/**
 * The scan page's "declared vs. built" check: this build's data use against the app's latest
 * store declaration, worked out in code (IOS-PRIV-005 / AND-DS-001) each time the page loads,
 * so changing the declaration updates every scan.
 */
export function DeclarationCheck({ slug, app, dataUse, declaration }: { slug: string; app: AppRow; dataUse: DataUse | null; declaration: DeclarationRow | null }) {
  const apple = app.platform !== "android";
  const ruleId = apple ? "IOS-PRIV-005" : "AND-DS-001";
  const rule = BUILTIN_RULES.find((r) => r.id === ruleId)!;
  const where = apple ? "App Store privacy label" : "Google Play Data safety form";
  const appLink = `/dashboard/${slug}/apps/${app.id}#declaration`;

  const shell = (body: React.ReactNode, tone: "rule" | "green" | "red" = "rule") => (
    <section
      id="declaration"
      aria-labelledby="declaration-h"
      className={cn("mt-8 scroll-mt-32 rounded-[6px] border bg-sheet", tone === "green" ? "border-green" : tone === "red" ? "border-red" : "border-rule")}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-rule px-5 py-3">
        <h2 id="declaration-h" className="text-[18px] font-bold">Declared vs. built</h2>
        <span className="font-mono text-[11px] font-semibold tracking-[0.08em] text-ink-3 uppercase">{where}</span>
      </div>
      <div className="p-5">{body}</div>
    </section>
  );

  if (!dataUse)
    return shell(
      <p className="text-[14.5px] text-ink-2">
        This scan was made with an older ShipCheck that didn&apos;t record which SDKs and data types the build uses. Scan again to compare it with your {where}.
      </p>,
    );

  const handled = [...new Set(dataUse.sources.flatMap((s) => s.dataTypes))].length;
  if (!declaration)
    return shell(
      <p className="text-[14.5px] text-ink-2">
        This build handles {handled} data type{handled === 1 ? "" : "s"} we can detect.{" "}
        <Link href={appLink} className="font-medium text-violet hover:underline">
          Add your {where}
        </Link>{" "}
        to check it covers them.
      </p>,
    );

  const decl = rowToDeclaration(declaration);
  const mismatches = compareDeclaration(dataUse, decl);
  const declaredWhen = (
    <span className="text-ink-2">
      Compared with the {where} saved {timeAgo(declaration.created_at)}.{" "}
      <Link href={appLink} className="font-medium text-violet hover:underline">
        Update it
      </Link>
    </span>
  );

  if (!mismatches.length)
    return shell(
      <p className="flex items-start gap-2.5 text-[14.5px]">
        <CircleCheck className="mt-0.5 size-5 shrink-0 text-green-text" />
        <span>
          <b className="text-green-text">Matches.</b> Every data type this build handles is declared. {declaredWhen}
        </span>
      </p>,
      "green",
    );

  const blockers = mismatches.filter((m) => m.severity === "blocker").length;
  return shell(
    <>
      <p className="text-[14.5px]">
        <b>
          {mismatches.length} data type{mismatches.length === 1 ? "" : "s"} missing from your {apple ? "label" : "form"}
          {blockers ? ` (${blockers} blocker${blockers === 1 ? "" : "s"})` : ""}.
        </b>{" "}
        {declaredWhen}
      </p>
      <ol className="mt-4 space-y-3">
        {mismatches.map((m) => {
          const f = mismatchFinding(m, decl);
          const s = SEVERITY[m.severity];
          return (
            <li key={m.dataType} className="grid grid-cols-[2rem_1fr] gap-x-2 rounded-[6px] border border-rule p-4 [overflow-wrap:anywhere]">
              <div className="flex flex-col items-center pt-0.5" aria-hidden>
                <SeverityMark severity={m.severity} className="size-5" />
                <span className="mt-1.5 w-0.5 flex-1 rounded-full" style={{ background: s.color, opacity: m.severity === "blocker" ? 1 : 0.6 }} />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className={cn("font-mono text-[12.5px] font-semibold tracking-[0.03em]", s.text)}>{ruleId}</span>
                  <span
                    className={cn(
                      "rounded-[4px] px-1.5 py-0.5 font-mono text-[10.5px] font-semibold tracking-[0.08em] uppercase",
                      m.confidence === "certain" ? "bg-ink text-white" : "border border-ink-3 text-ink-2",
                    )}
                    title={m.confidence === "certain" ? "A privacy manifest in the build lists this type." : "From SDK docs or a permission; check before acting."}
                  >
                    {m.confidence}
                  </span>
                </div>
                <h3 className="mt-2 text-[16px] font-bold leading-snug">{m.label}</h3>
                <p className="mt-1 max-w-[75ch] text-[15px] leading-relaxed">{f.message}</p>
                <ul className="mt-3 space-y-1.5" aria-label="Evidence">
                  {m.sources.slice(0, 5).map((src, i) => (
                    <li key={i} className={cn("flex min-w-0 flex-wrap items-baseline gap-x-3 rounded-[4px] px-2.5 py-1.5 font-mono text-[13px]", s.tint)}>
                      <span className="font-semibold text-ink">
                        {src.evidence.file ?? "build"}
                        {src.evidence.line ? <span className={s.text}>:{src.evidence.line}</span> : null}
                      </span>
                      <span className="text-ink-2">
                        {KIND[src.kind]} · {src.name}
                      </span>
                      {src.docs && (
                        <a href={src.docs} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 font-sans text-[12.5px] font-medium text-violet hover:underline">
                          vendor docs <ArrowUpRight className="size-3" />
                        </a>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            </li>
          );
        })}
      </ol>
      <p className="mt-4 max-w-[75ch] text-[14.5px] leading-relaxed text-ink-2">
        <span className="font-bold text-ink">Fix · </span>
        {rule.fix}
      </p>
      <p className="mt-2 flex flex-wrap items-center gap-x-4 text-[13.5px] text-ink-2">
        <span>{rule.guideline}</span>
        <a href={rule.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-violet hover:underline">
          Official guideline <ArrowUpRight className="size-3.5" />
        </a>
      </p>
    </>,
    blockers ? "red" : "rule",
  );
}
