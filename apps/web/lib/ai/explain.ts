import { createHash } from "node:crypto";
import type { FindingRow } from "../data";
import { allText, inventedCitations } from "./guard";
import { isObj, isStr, isStrArray, type Validation } from "./run";

export const EXPLAIN_PROMPT_VERSION = "explain-v2";

export type Explanation = {
  summary: string;
  why: string;
  steps: string[];
  code: { language: string; file: string; snippet: string };
  caveats: string;
};

export const EXPLAIN_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "why", "steps", "code", "caveats"],
  properties: {
    summary: { type: "string", description: "One or two plain-English sentences: what is wrong in this app." },
    why: { type: "string", description: "Why App Review or Google Play rejects this, citing only the rule's guideline." },
    steps: { type: "array", items: { type: "string" }, description: "2-6 concrete steps to fix it in this project." },
    code: {
      type: "object",
      additionalProperties: false,
      required: ["language", "file", "snippet"],
      properties: {
        language: { type: "string", description: "xml, swift, kotlin, gradle, json, yaml, text, or similar. Empty if no code applies." },
        file: { type: "string", description: "File to edit, taken from the evidence. Empty if unknown." },
        snippet: { type: "string", description: "Minimal code or config to add or change. Empty if no code applies." },
      },
    },
    caveats: { type: "string", description: "When this might not apply, or what to double-check. Empty if nothing." },
  },
} as const;

export const EXPLAIN_SYSTEM = `You explain App Store and Google Play pre-submission findings from Okayed to mobile developers.

Okayed's deterministic rules already decided this finding. Your job is only to explain it clearly and show the fix. Do not say the finding is wrong, re-judge it, or add new findings.

Rules:
- Cite only the guideline and store codes given in <rule>. Never mention any other guideline number, section number, or ITMS code, even if you believe it applies.
- Use the file and line from <evidence> when you say where to change something. Don't invent file names; leave "file" empty if the evidence has none.
- Keep the code snippet minimal and specific to this app: a plist entry, a manifest line, a Gradle change, a privacy-manifest entry. Purpose strings must explain the user benefit in one concrete sentence, never "Needed" or "This app needs access".
- You can't see the app's features. When you write text users will read (a purpose string, listing text, a support URL), never invent what the app does: put the unknown part in square brackets for the developer to fill in, e.g. "Take a photo of [what your users photograph] so you can [what it does for them]." Same for URLs and names: [your privacy policy URL].
- Statements to a store (encryption, tracking, required-reason codes, collected data) are the developer's to make. If the snippet contains one, say in "caveats" to confirm it's true for this app first.
- Never state an SDK version number that isn't in the finding; say "a version that includes a privacy manifest" instead.
- If confidence is "likely", say in "caveats" what the developer should verify before changing anything.
- Plain, direct English for a busy developer. No marketing, no hedging filler, no headings.`;

export function explainPrompt(f: FindingRow, ctx: { platform: string; framework: string | null; inputKind: string | null }): string {
  const evidence = (f.evidence.length ? f.evidence : [{ file: f.file ?? undefined, line: f.line ?? undefined }])
    .map((e) => `- ${e.file ?? "(build)"}${e.line ? `:${e.line}` : ""}${e.detail ? ` — ${e.detail}` : ""}`)
    .join("\n");
  return `<rule>
id: ${f.rule_id}
title: ${f.title ?? ""}
severity: ${f.severity}
guideline: ${f.guideline ?? "(none)"}
store codes: ${f.store_codes.join(", ") || "(none)"}
official source: ${f.source_url ?? "(none)"}
standard fix: ${f.fix ?? ""}
</rule>

<finding>
message: ${f.message}
confidence: ${f.confidence}
platform: ${ctx.platform}${ctx.framework && ctx.framework !== "native" ? ` (${ctx.framework})` : ""}
scanned: ${ctx.inputKind ?? "project"}
</finding>

<evidence>
${evidence || "- (no file evidence)"}
</evidence>

Explain this finding and how to fix it in this specific app.`;
}

/** Purpose strings in a snippet that claim a feature instead of leaving it for the developer to fill in. */
function inventedPurposeString(snippet: string): boolean {
  const strings = [...snippet.matchAll(/UsageDescription<\/key>\s*<string>([^<]*)<\/string>/g), ...snippet.matchAll(/UsageDescription["']?\s*[:=]\s*["']([^"']+)["']/g)].map((m) => m[1]!);
  return strings.some((s) => s.trim().length > 0 && !/\[[^\]]+\]/.test(s));
}

/** Version numbers in an answer that the finding never mentioned (the model guessing a "fixed in" release). */
function inventedVersions(json: { steps?: unknown; code?: unknown }, message: string): string[] {
  const text = [...(Array.isArray(json.steps) ? json.steps : []), isObj(json.code) ? json.code.snippet : ""].join("\n");
  return [...new Set(text.match(/\b\d+\.\d+(?:\.\d+)?\b/g) ?? [])].filter((v) => !message.includes(v));
}

export function validateExplanation(f: Pick<FindingRow, "guideline" | "store_codes"> & { rule_id?: string; message?: string }) {
  return (json: unknown): Validation<Explanation> => {
    const errors: string[] = [];
    if (!isObj(json)) return { ok: false, errors: ["answer must be a JSON object"] };
    if (!isStr(json.summary, 10, 800)) errors.push("summary must be 1-2 sentences");
    if (!isStr(json.why, 10, 1500)) errors.push("why is missing");
    if (!isStrArray(json.steps, 8, 600) || json.steps.length < 1) errors.push("steps must list 1-8 steps");
    const c = json.code;
    if (!isObj(c) || !isStr(c.language, 0, 20) || !isStr(c.file, 0, 300) || !isStr(c.snippet, 0, 4000)) errors.push("code must have language, file and snippet strings");
    if (!isStr(json.caveats, 0, 1000)) errors.push("caveats must be a string");
    if ((f.rule_id === "IOS-PERM-001" || f.rule_id === "IOS-PERM-002") && isObj(c) && typeof c.snippet === "string" && inventedPurposeString(c.snippet))
      errors.push("the purpose string invents a feature: put the unknown part in [square brackets]");
    if (f.rule_id === "IOS-PRIV-003" && f.message) for (const v of inventedVersions(json, f.message)) errors.push(`version ${v} isn't in the finding: say "a version that includes a privacy manifest" instead`);
    errors.push(...inventedCitations(allText(json), { guidelines: f.guideline ? [f.guideline] : [], storeCodes: f.store_codes }));
    return errors.length ? { ok: false, errors } : { ok: true, value: json as unknown as Explanation };
  };
}

/** Cache key: same org + same rule + same finding content + same prompt/model → same answer. */
export function explainCacheKey(orgId: string, f: FindingRow, ctx: { platform: string; provider: string; model: string }): string {
  return createHash("sha256")
    .update(
      JSON.stringify([
        EXPLAIN_PROMPT_VERSION,
        orgId,
        ctx.provider,
        ctx.model,
        ctx.platform,
        f.rule_id,
        f.severity,
        f.confidence,
        f.message,
        f.evidence,
        f.guideline,
        f.fix,
        f.source_url,
      ]),
    )
    .digest("hex");
}
