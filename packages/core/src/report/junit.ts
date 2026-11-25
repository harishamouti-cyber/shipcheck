import type { ScanReport } from "../types.js";

const esc = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** JUnit XML, for CI systems that show test results (GitLab, Jenkins, Bitrise, CircleCI, Azure). Info findings pass. */
export function toJunit(reports: ScanReport[]): string {
  const out: string[] = ['<?xml version="1.0" encoding="UTF-8"?>'];
  const failing = (r: ScanReport) => r.findings.filter((f) => f.severity !== "info").length;
  out.push(`<testsuites name="Okayed" tests="${reports.reduce((n, r) => n + Math.max(1, r.findings.length), 0)}" failures="${reports.reduce((n, r) => n + failing(r), 0)}">`);
  for (const r of reports) {
    const name = `${r.facts.platform}${r.facts.module ? `/${r.facts.module}` : ""} ${r.facts.bundleId ?? ""}`.trim();
    out.push(`  <testsuite name="${esc(name)}" tests="${Math.max(1, r.findings.length)}" failures="${failing(r)}" timestamp="${esc(r.scannedAt)}">`);
    if (!r.findings.length) out.push(`    <testcase classname="${esc(name)}" name="No issues found"/>`);
    for (const f of r.findings) {
      const e = f.evidence[0];
      const attrs = `classname="${esc(name)}" name="${esc(`${f.ruleId} ${f.rule.title}`)}"${e?.file ? ` file="${esc(e.file)}"` : ""}${e?.line ? ` line="${e.line}"` : ""}`;
      if (f.severity === "info") out.push(`    <testcase ${attrs}><system-out>${esc(f.message)}</system-out></testcase>`);
      else {
        const where = f.evidence.map((x) => [x.file, x.line].filter(Boolean).join(":") + (x.detail ? `  ${x.detail}` : "")).join("\n");
        out.push(`    <testcase ${attrs}><failure type="${f.severity}" message="${esc(f.message)}">${esc(`${where}\n\nFix: ${f.rule.fix}\n${f.rule.sourceUrl}`)}</failure></testcase>`);
      }
    }
    out.push("  </testsuite>");
  }
  out.push("</testsuites>");
  return out.join("\n");
}
