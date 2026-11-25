import type { ScanReport } from "../types.js";

const EMOJI = { blocker: "🛑", warning: "⚠️", info: "ℹ️" } as const;
const VERDICT = { RED: "🔴", YELLOW: "🟡", GREEN: "🟢" } as const;

/** Markdown for PR comments. The marker comment lets the GitHub Action update one comment in place. */
export function toMarkdown(reports: ScanReport[]): string {
  const out: string[] = ["<!-- okayed-report -->", "## Okayed"];
  for (const r of reports) {
    const f = r.facts;
    const name = f.platform === "ios" ? "iOS" : f.platform === "android" ? "Android" : "macOS";
    out.push("");
    const dist = f.platform === "macos" ? (f.distribution === "direct" ? " · outside the Mac App Store" : " · Mac App Store") : "";
    out.push(`### ${VERDICT[r.summary.verdict]} ${name}${f.module ? ` (${f.module})` : ""}${dist} — Ship Score **${r.summary.score}/100**`);
    out.push(`\`${f.bundleId ?? "unknown"}\`${f.version ? ` · v${f.version}` : ""} · ${r.summary.blocker} blocker · ${r.summary.warning} warning · ${r.summary.info} info`);
    out.push("");
    if (!r.findings.length) {
      out.push("No issues found by the built-in rules. ✅");
      continue;
    }
    out.push("| | Rule | Finding | Where |");
    out.push("|---|---|---|---|");
    for (const x of r.findings) {
      const e = x.evidence[0];
      const where = e?.file ? `\`${e.file}${e.line ? `:${e.line}` : ""}\`` : "";
      out.push(`| ${EMOJI[x.severity]} | [${x.ruleId}](${x.rule.sourceUrl}) | ${esc(x.message)}${x.confidence === "likely" ? " _(likely)_" : ""} | ${where} |`);
    }
    out.push("");
    out.push("<details><summary>How to fix</summary>\n");
    const seen = new Set<string>();
    for (const x of r.findings) {
      if (seen.has(x.ruleId)) continue;
      seen.add(x.ruleId);
      out.push(`- **${x.ruleId} · ${x.rule.title}** — ${esc(x.rule.fix)} (${x.rule.guideline})`);
    }
    out.push("\n</details>");
    if (r.accepted?.length) {
      out.push(`\n<details><summary>${r.accepted.length} accepted in .okayed/baseline.json (not scored)</summary>\n`);
      for (const a of r.accepted) out.push(`- **${a.ruleId} · ${a.rule.title}** — ${esc(a.message)} _Reason: ${esc(a.acceptedReason)}${a.acceptedUntil ? `, until ${a.acceptedUntil}` : ""}_`);
      out.push("\n</details>");
    }
    if (f.notAudited.length) {
      out.push("\n<details><summary>Not audited</summary>\n");
      for (const n of f.notAudited) out.push(`- ${esc(n)}`);
      out.push("\n</details>");
    }
  }
  out.push("");
  out.push("<sub>Okayed reduces rejection risk; it can't guarantee approval.</sub>");
  return out.join("\n");
}

function esc(s: string): string {
  return s.replace(/\|/g, "\\|").replace(/\n/g, " ");
}
