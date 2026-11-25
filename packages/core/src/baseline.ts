import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { ScanReport } from "./types.js";
import { summarize } from "./engine.js";

/** Findings the team accepted, with a reason, so CI only fails on new ones. */
export const BASELINE_FILE = ".okayed/baseline.json";
/** Blockers can only be accepted for this long, so they're re-checked. */
export const MAX_BLOCKER_DAYS = 180;
export type BaselineEntry = { ruleId: string; file?: string; message: string; reason: string; accepted: string; expires?: string; severity?: string };
export type Baseline = { version: 1; accepted: BaselineEntry[] };

/** Same finding across scans: rule + first file + message without numbers (line counts, versions and scores change). */
export function baselineKey(ruleId: string, file: string | undefined, message: string): string {
  return `${ruleId}|${file ?? ""}|${message.replace(/\d+/g, "#").replace(/\s+/g, " ").slice(0, 200)}`;
}
const keyOf = (f: ScanReport["findings"][number]) => baselineKey(f.ruleId, f.evidence.find((e) => e.file)?.file, f.message);

export function loadBaseline(root: string): Baseline | undefined {
  const p = join(root, BASELINE_FILE);
  if (!existsSync(p)) return undefined;
  try {
    const j = JSON.parse(readFileSync(p, "utf8")) as Partial<Baseline>;
    return j.version === 1 && Array.isArray(j.accepted) ? (j as Baseline) : undefined;
  } catch {
    return undefined;
  }
}

/** Move accepted (and not expired) findings out of the score; they stay visible in `accepted`. */
export function applyBaseline(report: ScanReport, baseline: Baseline | undefined, now = new Date()): ScanReport {
  if (!baseline?.accepted.length) return report;
  const live = new Map<string, BaselineEntry>();
  for (const e of baseline.accepted) {
    if (e.expires && new Date(e.expires) < now) continue;
    live.set(baselineKey(e.ruleId, e.file, e.message), e);
  }
  const accepted: NonNullable<ScanReport["accepted"]> = [];
  const findings = report.findings.filter((f) => {
    const hit = live.get(keyOf(f));
    if (!hit) return true;
    accepted.push({ ...f, acceptedReason: hit.reason, acceptedUntil: hit.expires });
    return false;
  });
  if (!accepted.length) return report;
  // A note everyone sees (CLI, PR comment, dashboard): accepted findings never look like a clean pass.
  const counts = new Map<string, number>();
  for (const a of accepted) counts.set(a.ruleId, (counts.get(a.ruleId) ?? 0) + 1);
  const note = `${accepted.length} finding${accepted.length === 1 ? "" : "s"} accepted in ${BASELINE_FILE}, not scored: ${[...counts].map(([r, n]) => (n > 1 ? `${r} ×${n}` : r)).join(", ")}.`.slice(0, 480);
  return { ...report, facts: { ...report.facts, notAudited: [...report.facts.notAudited, note] }, findings, accepted, summary: summarize(findings) };
}

/** Add the current findings (or only some) to the baseline. Blockers get an expiry. */
export function acceptFindings(root: string, findings: ScanReport["findings"], reason: string, opts: { now?: Date } = {}): { added: number; file: string } {
  const now = opts.now ?? new Date();
  const base: Baseline = loadBaseline(root) ?? { version: 1, accepted: [] };
  const existing = new Set(base.accepted.map((e) => baselineKey(e.ruleId, e.file, e.message)));
  let added = 0;
  for (const f of findings) {
    const file = f.evidence.find((e) => e.file)?.file;
    if (existing.has(baselineKey(f.ruleId, file, f.message))) continue;
    const expires = f.severity === "blocker" ? new Date(now.getTime() + MAX_BLOCKER_DAYS * 86_400_000).toISOString().slice(0, 10) : undefined;
    base.accepted.push({ ruleId: f.ruleId, file, message: f.message, reason, accepted: now.toISOString().slice(0, 10), ...(expires ? { expires } : {}), severity: f.severity });
    added++;
  }
  const path = join(root, BASELINE_FILE);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(base, null, 2) + "\n");
  return { added, file: path };
}
