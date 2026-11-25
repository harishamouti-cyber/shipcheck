import { redact } from "../ai/rejection";

/** Pure helpers for the admin review form (no server or database access, so they're easy to test). */

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

const GUIDELINE = /^\d+(\.\d+){0,3}(\([a-z]+\))?$/i;

/** "5.1.1, 2.3.10" → ["5.1.1", "2.3.10"]. */
export function parseGuidelines(raw: string): Parsed<string[]> {
  const parts = [...new Set(raw.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean))];
  if (parts.length > 10) return { ok: false, error: "List at most 10 guideline numbers." };
  const bad = parts.find((p) => !GUIDELINE.test(p));
  if (bad) return { ok: false, error: `“${bad}” isn't a guideline number like 5.1.1.` };
  return { ok: true, value: parts };
}

export type SpecInput = {
  proposedRuleId: string | null;
  platform: "ios" | "macos" | "android" | "apple" | "all";
  title: string;
  guideline: string | null;
  storeCodes: string[];
  severity: "blocker" | "warning" | "info";
  detection: string;
  fix: string | null;
  sourceUrl: string | null;
};

export const RULE_ID = /^[A-Z]{2,8}(-[A-Z0-9]{2,12}){1,3}$/;

/** Read the "new rule spec" part of the review form. */
export function parseSpec(form: FormData, existingRuleIds: Set<string>): Parsed<SpecInput> {
  const get = (k: string) => String(form.get(k) ?? "").trim();
  const proposedRuleId = get("spec_rule_id").toUpperCase() || null;
  if (proposedRuleId && !RULE_ID.test(proposedRuleId)) return { ok: false, error: "Rule IDs look like IOS-PRIV-006." };
  if (proposedRuleId && existingRuleIds.has(proposedRuleId)) return { ok: false, error: `${proposedRuleId} already exists. Link it instead, or pick a new ID.` };
  const platform = get("spec_platform");
  if (!["ios", "macos", "android", "apple", "all"].includes(platform)) return { ok: false, error: "Pick the platform the new rule runs on." };
  const severity = get("spec_severity");
  if (!["blocker", "warning", "info"].includes(severity)) return { ok: false, error: "Pick a severity." };
  const title = get("spec_title");
  if (title.length < 3 || title.length > 200) return { ok: false, error: "Give the new rule a short title." };
  const detection = redact(get("spec_detection"));
  if (detection.length < 10) return { ok: false, error: "Describe what the code check should look for." };
  const sourceUrl = get("spec_source_url") || null;
  if (sourceUrl && !/^https:\/\/[^\s]+$/.test(sourceUrl)) return { ok: false, error: "The official source link must start with https://." };
  const storeCodes = [...new Set(get("spec_store_codes").split(/[,\s]+/).filter(Boolean))];
  if (storeCodes.length > 10 || storeCodes.some((c) => c.length > 60)) return { ok: false, error: "List at most 10 store codes." };
  return {
    ok: true,
    value: {
      proposedRuleId,
      platform: platform as SpecInput["platform"],
      title,
      guideline: get("spec_guideline").slice(0, 200) || null,
      storeCodes,
      severity: severity as SpecInput["severity"],
      detection: detection.slice(0, 4000),
      fix: redact(get("spec_fix")).slice(0, 4000) || null,
      sourceUrl: sourceUrl?.slice(0, 2000) ?? null,
    },
  };
}

/** Below this many reports, a public percentage would say more about luck than about the rules. */
export const MIN_PUBLIC_REJECTIONS = 20;

/** "Caught 17 of the last 24 real rejections", or null until enough real results were reported to mean something. */
export function accuracyLine(a: { caught: number; rejections: number } | null): string | null {
  if (!a || a.rejections < MIN_PUBLIC_REJECTIONS) return null;
  return `Caught ${a.caught} of the last ${a.rejections} real rejections`;
}
