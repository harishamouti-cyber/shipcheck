import type { AppFacts, Finding, Policy, Rule, ScanReport } from "./types.js";
import { BUILTIN_RULES } from "./rules/index.js";
import defaultPolicy from "./config/policy.json";

export const VERSION = "0.1.0";
export const DEFAULT_POLICY = defaultPolicy as Policy;

const SEV_ORDER = { blocker: 0, warning: 1, info: 2 } as const;

export function ruleApplies(rule: Rule, facts: AppFacts): boolean {
  if (rule.platform === "all") return true;
  if (rule.platform === "apple") return facts.platform === "ios" || facts.platform === "macos";
  return rule.platform === facts.platform;
}

export type RunOptions = { rules?: Rule[]; policy?: Policy; now?: Date; disabled?: string[] };

export function runRules(facts: AppFacts, opts: RunOptions = {}): ScanReport {
  const rules = (opts.rules ?? BUILTIN_RULES).filter((r) => ruleApplies(r, facts) && !opts.disabled?.includes(r.id));
  const ctx = { policy: opts.policy ?? DEFAULT_POLICY, now: opts.now ?? new Date() };
  const findings: ScanReport["findings"] = [];
  for (const rule of rules) {
    let results: Omit<Finding, "ruleId">[] = [];
    try {
      results = rule.check(facts, ctx);
    } catch (err) {
      facts.notAudited.push(`Rule ${rule.id} failed to run: ${(err as Error).message}`);
      continue;
    }
    const { check: _check, ...meta } = rule;
    for (const r of results) findings.push({ ruleId: rule.id, ...r, rule: meta });
  }
  findings.sort((a, b) => SEV_ORDER[a.severity] - SEV_ORDER[b.severity] || a.ruleId.localeCompare(b.ruleId));
  return {
    tool: { name: "shipcheck", version: VERSION },
    scannedAt: ctx.now.toISOString(),
    facts: {
      platform: facts.platform,
      inputKind: facts.inputKind,
      framework: facts.framework,
      module: facts.module,
      formFactor: facts.android?.formFactor,
      bundleId: facts.bundleId,
      version: facts.version,
      notAudited: facts.notAudited,
      root: facts.root,
    },
    findings,
    summary: summarize(findings),
  };
}

/** Ship Score: 100 minus weighted penalties, capped by the worst severity present. */
export function summarize(findings: Finding[]): ScanReport["summary"] {
  const count = (s: Finding["severity"]) => findings.filter((f) => f.severity === s).length;
  const blocker = count("blocker");
  const warning = count("warning");
  const info = count("info");
  let score = 100;
  for (const f of findings) {
    if (f.severity === "blocker") score -= f.confidence === "certain" ? 30 : 20;
    else if (f.severity === "warning") score -= f.confidence === "certain" ? 8 : 5;
    else score -= 1;
  }
  if (blocker) score = Math.min(score, 59);
  else if (warning) score = Math.min(score, 89);
  score = Math.max(0, Math.round(score));
  return { blocker, warning, info, score, verdict: blocker ? "RED" : warning ? "YELLOW" : "GREEN" };
}
