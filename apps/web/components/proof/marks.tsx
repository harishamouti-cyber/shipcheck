import { cn } from "@/lib/utils";
import type { Severity, Verdict } from "@/lib/data";

/** CMYK + tint control strip, as printed along the edge of a press proof. */
export function ControlStrip({ className }: { className?: string }) {
  const swatches = ["#00a3e0", "#e6007e", "#ffd400", "#15171a", "#7fd1f0", "#f28cc2", "#ffe97a", "#8a9097"];
  return (
    <div className={cn("flex", className)} aria-hidden>
      {swatches.map((c) => (
        <span key={c} className="h-2.5 w-5" style={{ background: c }} />
      ))}
    </div>
  );
}

/**
 * The Okayed mark: two inks overprint into a tick, and where they meet they print solid.
 * The joint uses currentColor, so it is ink on light and cyan, and white on dark.
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={cn("size-5 shrink-0", className)} aria-hidden fill="none" strokeLinecap="round" strokeWidth="21">
      <path d="M11.5 33.5 25.5 48.5" stroke="#e6007e" />
      <path d="M25.5 48.5 52.5 15.5" stroke="#ffd400" />
      <path d="M33.18 41.34L24.98 32.55L17.37 41.85A10.5 10.5 0 1 0 33.18 41.34Z" fill="currentColor" />
    </svg>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 font-display text-[24px] font-extrabold leading-none tracking-[-0.03em]", className)}>
      <LogoMark className="size-[1.4em]" />
      Okayed
    </span>
  );
}

const VERDICT = {
  GREEN: { word: "PASSED", color: "var(--color-green)" },
  YELLOW: { word: "QUERY", color: "var(--color-amber-text)" },
  RED: { word: "HOLD", color: "var(--color-violet)" },
} as const;

/** The rubber stamp a proof gets: PASSED / QUERY / HOLD. */
export function VerdictStamp({ verdict, detail, className, size = "md" }: { verdict: Verdict; detail?: string; className?: string; size?: "md" | "lg" }) {
  const v = VERDICT[verdict];
  return (
    <div
      className={cn("inline-block -rotate-[6deg] rounded-[3px] border-[3px] px-3.5 py-1.5 text-center font-display font-extrabold leading-none", className)}
      style={{ color: v.color, borderColor: v.color }}
      role="img"
      aria-label={`Verdict ${verdict}: ${v.word}${detail ? `, ${detail}` : ""}`}
    >
      <span className={cn("block tracking-[0.02em]", size === "lg" ? "text-[44px]" : "text-[28px]")}>{v.word}</span>
      {detail && <span className={cn("mt-1 block font-mono font-semibold tracking-[0.12em]", size === "lg" ? "text-[12px]" : "text-[10.5px]")}>{detail}</span>}
    </div>
  );
}

/** Small inline verdict tag for tables. */
export function VerdictTag({ verdict }: { verdict: Verdict }) {
  const styles = {
    GREEN: "bg-green-tint text-green-text",
    YELLOW: "bg-amber-tint text-amber-text",
    RED: "bg-red-tint text-red-text",
  }[verdict];
  return <span className={cn("inline-flex h-6 items-center rounded-[4px] px-2 font-mono text-[11px] font-semibold tracking-[0.06em]", styles)}>{verdict}</span>;
}

export function scoreColor(score: number) {
  return score >= 90 ? "var(--color-green-text)" : score >= 60 ? "var(--color-amber-text)" : "var(--color-red-text)";
}

export const SEVERITY = {
  blocker: { label: "Blocker", color: "var(--color-red)", text: "text-red-text", tint: "bg-red-tint" },
  warning: { label: "Warning", color: "var(--color-amber)", text: "text-amber-text", tint: "bg-amber-tint" },
  info: { label: "Info", color: "var(--color-cyan-deep)", text: "text-cyan-ink", tint: "bg-[#e3f4fb]" },
} as const satisfies Record<Severity, unknown>;

/** Proofreader's margin mark: a ring for blockers, a triangle for warnings, a dot for info. */
export function SeverityMark({ severity, className }: { severity: Severity; className?: string }) {
  const c = SEVERITY[severity].color;
  return (
    <svg viewBox="0 0 16 16" className={cn("size-4 shrink-0", className)} aria-label={SEVERITY[severity].label} role="img">
      {severity === "blocker" && <circle cx="8" cy="8" r="6" fill="none" stroke={c} strokeWidth="2.2" />}
      {severity === "warning" && <path d="M8 2.2 14.2 13H1.8Z" fill="none" stroke={c} strokeWidth="2" strokeLinejoin="round" />}
      {severity === "info" && <circle cx="8" cy="8" r="3.5" fill={c} />}
    </svg>
  );
}
