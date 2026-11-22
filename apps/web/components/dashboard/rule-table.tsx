import { ArrowUpRight } from "lucide-react";
import { BUILTIN_RULES } from "@shipcheck/core";
import { SeverityMark } from "@/components/proof/marks";
import { timeAgo } from "@/lib/format";
import type { SeenCount } from "@/lib/learning/data";

const PLATFORM: Record<string, string> = { ios: "iOS", macos: "macOS", apple: "iOS · macOS", android: "Android", all: "All" };

/** Every built-in rule with how often real rejections have been linked to it. */
export function RuleTable({ seen, showFix = false }: { seen: Map<string, SeenCount>; showFix?: boolean }) {
  const max = Math.max(1, ...[...seen.values()].map((s) => s.times_seen));
  const rows = BUILTIN_RULES.map((r) => ({ rule: r, s: seen.get(r.id) })).sort(
    (a, b) => (b.s?.times_seen ?? 0) - (a.s?.times_seen ?? 0) || a.rule.id.localeCompare(b.rule.id),
  );
  return (
    <div className="overflow-hidden rounded-[6px] border border-ink bg-sheet">
      <table className="w-full border-collapse text-left text-[14.5px]">
        <thead>
          <tr className="border-b border-ink bg-paper font-mono text-[11px] tracking-[0.1em] text-ink-2 uppercase">
            <th className="w-10 py-3 pl-4 font-semibold" scope="col"><span className="sr-only">Severity</span></th>
            <th className="py-3 pr-4 font-semibold" scope="col">Rule</th>
            <th className="hidden py-3 pr-4 font-semibold md:table-cell" scope="col">Store</th>
            <th className="w-[38%] py-3 pr-4 font-semibold" scope="col">Times seen</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ rule: r, s }) => {
            const n = s?.times_seen ?? 0;
            return (
              <tr key={r.id} id={r.id} className="border-b border-rule align-top last:border-0 target:bg-red-tint">
                <td className="py-3 pl-4"><SeverityMark severity={r.severity} className="mt-0.5" /></td>
                <td className="py-3 pr-4">
                  <span className="font-mono text-[12.5px] font-semibold">{r.id}</span>
                  <span className="block text-ink">{r.title}</span>
                  {showFix && <span className="mt-1 block text-[13.5px] leading-relaxed text-ink-2">{r.fix}</span>}
                  <a href={r.sourceUrl} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-[13px] font-medium text-violet hover:underline">
                    {r.guideline} <ArrowUpRight className="size-3.5" />
                  </a>
                </td>
                <td className="hidden py-3 pr-4 text-ink-2 md:table-cell">{PLATFORM[r.platform] ?? r.platform}</td>
                <td className="py-3 pr-4">
                  <div className="flex items-center gap-3">
                    <span className="w-8 shrink-0 text-right font-mono text-[15px] font-semibold tabular">{n}</span>
                    <span className="relative h-2 flex-1 overflow-hidden rounded-[2px] bg-paper-2" aria-hidden>
                      <span className="absolute inset-y-0 left-0 bg-cyan" style={{ width: `${(n / max) * 100}%` }} />
                    </span>
                  </div>
                  <span className="mt-1 block pl-11 text-[12.5px] text-ink-3">{s?.last_seen ? `last ${timeAgo(s.last_seen)}` : "not yet"}</span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** The accuracy figure, or an honest empty state. */
export function AccuracyFigure({ caught, total, className }: { caught: number; total: number; className?: string }) {
  if (total === 0) {
    return (
      <div className={className}>
        <p className="font-display text-[28px] font-extrabold leading-none tracking-[-0.02em] text-ink-3">No reports yet</p>
        <p className="mt-2 text-[14px] text-ink-2">The number appears once users report what the store decided for a scan.</p>
      </div>
    );
  }
  const pct = Math.round((caught / total) * 100);
  return (
    <div className={className}>
      <p className="flex items-baseline gap-2 font-display font-extrabold tracking-[-0.03em]">
        <span className="text-[56px] leading-none tabular">{caught}</span>
        <span className="text-[22px] text-ink-3">of {total}</span>
      </p>
      <p className="mt-2 text-[14.5px] text-ink-2">
        real rejections were flagged by ShipCheck before submission <span className="font-mono text-[12.5px] text-ink-3">({pct}%)</span>
      </p>
    </div>
  );
}
