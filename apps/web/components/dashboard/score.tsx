import { scoreColor } from "@/components/proof/marks";
import { cn } from "@/lib/utils";

export function Score({ value, className }: { value: number; className?: string }) {
  return (
    <span className={cn("font-display font-extrabold tabular tracking-[-0.02em]", className)} style={{ color: scoreColor(value) }}>
      {value}
    </span>
  );
}

/** Severity counts as proofreader marks: ●2 ▲3 ·1 */
export function Counts({ blocker, warning, info }: { blocker: number; warning: number; info: number }) {
  return (
    <span className="inline-flex items-center gap-3 font-mono text-[13px] tabular">
      <span className={blocker ? "font-semibold text-red-text" : "text-ink-3"} title="Blockers">
        {blocker} <span className="sr-only">blockers</span><span aria-hidden className="text-[10px] tracking-[0.06em]">BLK</span>
      </span>
      <span className={warning ? "text-amber-text" : "text-ink-3"} title="Warnings">
        {warning} <span className="sr-only">warnings</span><span aria-hidden className="text-[10px] tracking-[0.06em]">WRN</span>
      </span>
      <span className="text-ink-3" title="Info">
        {info} <span className="sr-only">info</span><span aria-hidden className="text-[10px] tracking-[0.06em]">INF</span>
      </span>
    </span>
  );
}
