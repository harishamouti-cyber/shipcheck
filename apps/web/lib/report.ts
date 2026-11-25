import type { ScanReport, UploadMeta } from "@okayed/core";
import { sanitizeDataUse } from "./store/declarations";

/** Check that untrusted JSON is shaped like an Okayed ScanReport before it reaches the database. */

const PLATFORMS = ["ios", "macos", "android"];
const SEVERITIES = ["blocker", "warning", "info"];
const CONFIDENCES = ["certain", "likely"];
const VERDICTS = ["GREEN", "YELLOW", "RED"];
export const MAX_FINDINGS = 2000;
export const MAX_REPORTS = 20;

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isStr = (v: unknown, max = 10_000): v is string => typeof v === "string" && v.length <= max;
const isInt = (v: unknown, min = 0, max = 1e9) => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

export function validateReport(input: unknown, where = "report"): Result<ScanReport> {
  const bad = (msg: string): Result<ScanReport> => ({ ok: false, error: `${where}: ${msg}` });
  if (!isObj(input)) return bad("must be an object");
  const { facts, summary, findings, tool } = input;
  if (!isObj(tool) || !isStr(tool.version, 50)) return bad("tool.version missing");
  if (!isObj(facts)) return bad("facts missing");
  if (!isStr(facts.platform) || !PLATFORMS.includes(facts.platform)) return bad("facts.platform must be ios, macos or android");
  if (facts.bundleId !== undefined && !isStr(facts.bundleId, 255)) return bad("facts.bundleId too long");
  if (facts.notAudited !== undefined && (!Array.isArray(facts.notAudited) || !facts.notAudited.every((s) => isStr(s, 500))))
    return bad("facts.notAudited must be a list of strings");
  if (!isObj(summary)) return bad("summary missing");
  if (!isInt(summary.score, 0, 100)) return bad("summary.score must be 0-100");
  if (!isStr(summary.verdict) || !VERDICTS.includes(summary.verdict)) return bad("summary.verdict must be GREEN, YELLOW or RED");
  for (const k of ["blocker", "warning", "info"]) if (!isInt(summary[k])) return bad(`summary.${k} must be a count`);
  if (input.scannedAt !== undefined && (!isStr(input.scannedAt, 40) || Number.isNaN(Date.parse(input.scannedAt))))
    return bad("scannedAt must be an ISO date");
  if (!Array.isArray(findings)) return bad("findings must be a list");
  if (findings.length > MAX_FINDINGS) return bad(`too many findings (max ${MAX_FINDINGS})`);
  for (const [i, f] of findings.entries()) {
    const at = `findings[${i}]`;
    if (!isObj(f)) return bad(`${at} must be an object`);
    if (!isStr(f.ruleId, 64) || !f.ruleId) return bad(`${at}.ruleId missing`);
    if (!isStr(f.severity) || !SEVERITIES.includes(f.severity)) return bad(`${at}.severity invalid`);
    if (!isStr(f.confidence) || !CONFIDENCES.includes(f.confidence)) return bad(`${at}.confidence invalid`);
    if (!isStr(f.message, 5000)) return bad(`${at}.message missing`);
    if (!Array.isArray(f.evidence)) return bad(`${at}.evidence must be a list`);
    for (const e of f.evidence) {
      if (!isObj(e)) return bad(`${at}.evidence entries must be objects`);
      if (e.file !== undefined && !isStr(e.file, 1000)) return bad(`${at}.evidence.file invalid`);
      if (e.line !== undefined && !isInt(e.line, 0, 10_000_000)) return bad(`${at}.evidence.line invalid`);
    }
    if (f.rule !== undefined) {
      if (!isObj(f.rule)) return bad(`${at}.rule must be an object`);
      const url = f.rule.sourceUrl;
      if (url !== undefined && (!isStr(url, 2000) || !/^https:\/\//.test(url))) return bad(`${at}.rule.sourceUrl must be https`);
      if (f.rule.storeCodes !== undefined && (!Array.isArray(f.rule.storeCodes) || !f.rule.storeCodes.every((s) => isStr(s, 100))))
        return bad(`${at}.rule.storeCodes must be strings`);
    }
  }
  if ("deadlines" in input) {
    const list = Array.isArray(input.deadlines) ? input.deadlines.slice(0, 20) : [];
    input.deadlines = list
      .filter((d): d is Record<string, unknown> => isObj(d) && isStr(d.date, 10) && /^\d{4}-\d\d-\d\d$/.test(d.date) && isStr(d.title, 120) && isStr(d.detail, 500) && ["overdue", "due", "upcoming", "ok", "check"].includes(String(d.status)))
      .map((d) => ({ date: d.date, title: d.title, detail: d.detail, status: d.status, ...(isStr(d.url, 500) && /^https:\/\//.test(d.url) ? { url: d.url } : {}) }));
  }
  // Accepted findings stay on the sender's machine; a summary is already in notAudited.
  if ("accepted" in input) delete input.accepted;
  // The build's data use (SDK and data-type names) is kept only in a clean, bounded shape.
  if ("dataUse" in input) {
    const clean = sanitizeDataUse(input.dataUse);
    if (clean) input.dataUse = clean;
    else delete input.dataUse;
  }
  return { ok: true, value: input as unknown as ScanReport };
}

export function validateMeta(input: unknown): Result<UploadMeta> {
  if (input === undefined) return { ok: true, value: { source: "cli" } };
  if (!isObj(input)) return { ok: false, error: "meta must be an object" };
  const source = input.source ?? "cli";
  if (source !== "cli" && source !== "action") return { ok: false, error: "meta.source must be cli or action" };
  if (input.commitSha !== undefined && !(isStr(input.commitSha) && /^[0-9a-fA-F]{7,64}$/.test(input.commitSha)))
    return { ok: false, error: "meta.commitSha must be a git SHA" };
  for (const k of ["branch", "repo", "appName"] as const)
    if (input[k] !== undefined && !isStr(input[k], 255)) return { ok: false, error: `meta.${k} must be a short string` };
  if (input.prNumber !== undefined && !isInt(input.prNumber, 1)) return { ok: false, error: "meta.prNumber must be a number" };
  return {
    ok: true,
    value: {
      source,
      commitSha: input.commitSha as string | undefined,
      branch: input.branch as string | undefined,
      repo: input.repo as string | undefined,
      prNumber: input.prNumber as number | undefined,
      appName: input.appName as string | undefined,
    },
  };
}
