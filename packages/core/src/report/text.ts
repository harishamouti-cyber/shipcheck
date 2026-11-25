import type { ScanReport } from "../types.js";

const useColor = () => !process.env.NO_COLOR && process.env.FORCE_COLOR !== "0" && (process.stdout.isTTY || !!process.env.FORCE_COLOR);
const c = (code: string) => (s: string) => (useColor() ? `\x1b[${code}m${s}\x1b[0m` : s);
const red = c("31"), yellow = c("33"), green = c("32"), blue = c("36"), dim = c("2"), bold = c("1");

const ICON = { blocker: "✖", warning: "▲", info: "●" } as const;
const COLOR = { blocker: red, warning: yellow, info: blue } as const;

export function toText(reports: ScanReport[]): string {
  const lines: string[] = [];
  for (const r of reports) {
    const f = r.facts;
    const verdictColor = r.summary.verdict === "RED" ? red : r.summary.verdict === "YELLOW" ? yellow : green;
    lines.push("");
    lines.push(bold(`Okayed · ${f.platform === "ios" ? "iOS" : f.platform === "android" ? "Android" : "macOS"} · ${f.inputKind}${f.framework !== "native" ? ` (${f.framework})` : ""}${f.module ? ` · module ${f.module}` : ""}${f.formFactor && f.formFactor !== "phone" ? ` · ${f.formFactor}` : ""}${f.platform === "macos" ? (f.distribution === "direct" ? " · outside the Mac App Store (Developer ID)" : " · Mac App Store") : ""}`));
    lines.push(dim(`${f.bundleId ?? "unknown bundle id"}${f.version ? ` · v${f.version}` : ""}`));
    lines.push("");
    if (!r.findings.length) lines.push(green("  ✔ No issues found by the built-in rules."));
    const lastOfRule = new Map(r.findings.map((x, i) => [x.ruleId, i]));
    r.findings.forEach((x, i) => {
      const col = COLOR[x.severity];
      lines.push(`  ${col(ICON[x.severity] + " " + x.severity.toUpperCase().padEnd(7))} ${bold(x.ruleId)} ${x.rule.title}${x.confidence === "likely" ? dim(" (likely)") : ""}`);
      lines.push(`    ${x.message}`);
      for (const e of x.evidence.slice(0, 3)) {
        const loc = e.file ? `${e.file}${e.line ? `:${e.line}` : ""}` : "";
        lines.push(dim(`    → ${loc}${loc && e.detail ? "  " : ""}${e.detail ?? ""}`));
      }
      if (lastOfRule.get(x.ruleId) === i) {
        lines.push(dim(`    Fix: ${x.rule.fix}`));
        lines.push(dim(`    ${x.rule.guideline}${x.rule.storeCodes?.length ? ` · ${x.rule.storeCodes.join(", ")}` : ""} · ${x.rule.sourceUrl}`));
      }
      lines.push("");
    });
    if (r.accepted?.length) {
      lines.push(dim("  Accepted in .okayed/baseline.json (not scored):"));
      for (const a of r.accepted) lines.push(dim(`    ✓ ${a.ruleId} ${a.rule.title}: ${a.acceptedReason}${a.acceptedUntil ? ` (until ${a.acceptedUntil})` : ""}`));
      lines.push("");
    }
    if (f.notAudited.length) {
      lines.push(dim("  Not audited:"));
      for (const n of f.notAudited) lines.push(dim(`    – ${n}`));
      lines.push("");
    }
    lines.push(`  ${verdictColor(bold(`${r.summary.verdict}  Ship Score ${r.summary.score}/100`))}   ${red(`${r.summary.blocker} blocker`)} · ${yellow(`${r.summary.warning} warning`)} · ${blue(`${r.summary.info} info`)}`);
  }
  lines.push("");
  lines.push(dim("  Okayed reduces rejection risk; it can't guarantee approval."));
  lines.push("");
  return lines.join("\n");
}
