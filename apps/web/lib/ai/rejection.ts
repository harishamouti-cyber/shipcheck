import { createHash } from "node:crypto";
import { BUILTIN_RULES } from "@okayed/core";
import { RULE_TOPICS } from "./rule-topics";
import { allText, inventedCitations, numbersIn } from "./guard";
import { isObj, isStr, isStrArray, type Validation } from "./run";

export const REJECTION_PROMPT_VERSION = "rejection-v1";
export const MAX_EMAIL_CHARS = 20_000;

export type ParsedRejection = {
  platform: "ios" | "macos" | "android" | "unknown";
  guidelines: string[];
  storeCodes: string[];
  summary: string;
  rootCause: string;
  trigger: string;
  fix: string;
};

/**
 * Remove personal and company details before the text goes to the AI or the database
 * (spec §7.5): emails, phone numbers, links with tracking, IDs, and greeting/sign-off names.
 */
export function redact(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[email]")
    .replace(/https?:\/\/(?!developer\.apple\.com|support\.google\.com|play\.google\.com\/console\/about|developer\.android\.com)\S+/gi, "[link]")
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "[id]")
    .replace(/(?:\+?\d[\d\s().-]{8,}\d)/g, (m) => (/\d+\.\d+\.\d+/.test(m) ? m : "[phone]"))
    .replace(/\b(?:Submission|App|Apple|Bundle|Order|Case|Ticket)\s+ID:?\s*[\w.-]+/gi, (m) => `${m.split(/\s+/)[0]} ID: [id]`)
    .replace(/^(\s*(?:Hello|Hi|Dear)\s+)[^,\n]{1,60},/gim, "$1[name],")
    .replace(/^(\s*(?:Best regards|Regards|Thanks|Thank you|Sincerely),?\s*\n)(?:.*\n?){0,3}$/gim, "$1[signature]\n")
    .trim();
}

export const REJECTION_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["platform", "guidelines", "storeCodes", "summary", "rootCause", "trigger", "fix"],
  properties: {
    platform: { type: "string", enum: ["ios", "macos", "android", "unknown"] },
    guidelines: { type: "array", items: { type: "string" }, description: "Guideline numbers exactly as written in the email, e.g. 5.1.1 or 2.3.10. Empty if none." },
    storeCodes: { type: "array", items: { type: "string" }, description: "ITMS-xxxxx codes or Play policy names exactly as written in the email. Empty if none." },
    summary: { type: "string", description: "Two or three sentences, paraphrased, no names, company names, app names or IDs." },
    rootCause: { type: "string", description: "What the reviewer objected to, in plain English." },
    trigger: { type: "string", description: "What in the app or listing most likely caused it." },
    fix: { type: "string", description: "What to change before resubmitting." },
  },
} as const;

export const REJECTION_SYSTEM = `You read App Store Review and Google Play rejection messages for Okayed and turn them into structured notes.

Rules:
- Copy guideline numbers and store codes exactly as they appear in <email>. Never add a guideline number or code that isn't in the email, even if you think it applies.
- Paraphrase. Do not copy sentences from the email into summary, rootCause, trigger or fix.
- Leave out every person's name, company name, app name, email address and ID. Text in brackets like [name] or [id] was removed on purpose; don't guess what it was.
- If the message isn't a rejection or you can't tell the platform, use platform "unknown" and explain in summary.
- Plain English for a developer. No filler.`;

export function rejectionPrompt(redacted: string, notes?: string): string {
  return `<email>
${redacted}
</email>${notes ? `\n\n<developer_notes>\n${notes.slice(0, 2000)}\n</developer_notes>` : ""}

Extract the rejection details.`;
}

export function validateRejection(redacted: string) {
  const allowedGuidelines = numbersIn(redacted);
  const allowedCodes = redacted.match(/\bITMS-\d{5}\b/g) ?? [];
  return (json: unknown): Validation<ParsedRejection> => {
    const errors: string[] = [];
    if (!isObj(json)) return { ok: false, errors: ["answer must be a JSON object"] };
    if (!["ios", "macos", "android", "unknown"].includes(String(json.platform))) errors.push("platform must be ios, macos, android or unknown");
    if (!isStrArray(json.guidelines, 10, 20)) errors.push("guidelines must be a list of numbers");
    if (!isStrArray(json.storeCodes, 10, 120)) errors.push("storeCodes must be a list");
    for (const k of ["summary", "rootCause", "trigger", "fix"] as const) if (!isStr(json[k], 1, 2000)) errors.push(`${k} is missing`);
    if (!errors.length) {
      // Every guideline and code must literally appear in the email.
      for (const g of json.guidelines as string[]) if (!redacted.includes(g)) errors.push(`guideline ${g} isn't in the email`);
      for (const c of json.storeCodes as string[]) if (!redacted.includes(c)) errors.push(`code ${c} isn't in the email`);
      errors.push(...inventedCitations(allText([json.summary, json.rootCause, json.trigger, json.fix]), { guidelines: allowedGuidelines, storeCodes: allowedCodes }));
    }
    return errors.length ? { ok: false, errors } : { ok: true, value: json as unknown as ParsedRejection };
  };
}

/**
 * Link a parsed rejection to Okayed rules, in code (never chosen by the AI):
 * - a matching store code is a strong link;
 * - with the rejection's text, a rule must be about what the text says (RULE_TOPICS), and cite the same
 *   guideline when one is named. No topic match means no link: a wrong link would inflate the accuracy number;
 * - without text (older rows), rules on the same platform that cite the same guideline.
 */
export function matchRules(p: Pick<ParsedRejection, "platform" | "guidelines" | "storeCodes"> & Partial<Pick<ParsedRejection, "summary" | "rootCause" | "trigger" | "fix">>): string[] {
  const apple = p.platform === "ios" || p.platform === "macos";
  const onPlatform = BUILTIN_RULES.filter((r) =>
    p.platform === "unknown" ? true : r.platform === p.platform || r.platform === "all" || (apple && r.platform === "apple"),
  );
  const byCode = onPlatform.filter((r) => (r.storeCodes ?? []).some((c) => p.storeCodes.includes(c)));
  if (byCode.length) return byCode.map((r) => r.id);
  const cites = (r: (typeof BUILTIN_RULES)[number]) => numbersIn(r.guideline).some((n) => p.guidelines.some((g) => g === n || g.startsWith(`${n}(`)));
  const text = [p.summary, p.rootCause, p.trigger, p.fix, ...p.storeCodes].filter(Boolean).join("\n");
  if (text.trim()) {
    const about = onPlatform.filter((r) => RULE_TOPICS[r.id]?.test(text));
    // A named guideline narrows it (a 5.1.1 rejection isn't about 2.1), unless none of those rules cite it.
    const both = p.guidelines.length ? about.filter(cites) : [];
    return (both.length ? both : p.guidelines.length && p.platform !== "android" ? [] : about).map((r) => r.id);
  }
  if (!p.guidelines.length) return [];
  return onPlatform.filter(cites).map((r) => r.id);
}

export function rejectionCacheKey(orgId: string, redacted: string, ctx: { provider: string; model: string }): string {
  return createHash("sha256").update(JSON.stringify([REJECTION_PROMPT_VERSION, orgId, ctx.provider, ctx.model, redacted])).digest("hex");
}

// ---------------------------------------------------------------- Resolution Center reply

export const REPLY_PROMPT_VERSION = "reply-v1";

export type ReplyDraft = { reply: string; checklist: string[] };

export const REPLY_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["reply", "checklist"],
  properties: {
    reply: { type: "string", description: "The message to paste into App Store Connect's Resolution Center (or Play Console appeal). 80-220 words." },
    checklist: { type: "array", items: { type: "string" }, description: "2-5 things the developer must confirm are true before sending." },
  },
} as const;

export const REPLY_SYSTEM = `You draft replies to App Review (App Store Connect Resolution Center) or Google Play policy appeals for Okayed users.

Rules:
- Cite only the guidelines and codes given in <rejection>. Never add another guideline number or code.
- State only changes the developer says they made in <developer_notes>. If there are no notes, describe the fix from <rejection> as planned work using placeholders like [describe the change], never as done.
- Polite, specific, short. Thank the reviewer once, say what changed and where, and how they can verify it (which screen or build). No pleading, no arguing, no promises about future reviews.
- No names, no company names. The developer will add a sign-off.
- In "checklist", list what the developer must confirm before sending (for example: the new build is uploaded, the purpose string is visible in the permission prompt).`;

export function replyPrompt(r: { platform: string; guidelines: string[]; storeCodes: string[]; summary: string; rootCause: string | null; fix: string | null }, notes?: string): string {
  return `<rejection>
platform: ${r.platform}
guidelines: ${r.guidelines.join(", ") || "(none)"}
codes: ${r.storeCodes.join(", ") || "(none)"}
summary: ${r.summary}
root cause: ${r.rootCause ?? ""}
fix: ${r.fix ?? ""}
</rejection>

<developer_notes>
${notes?.trim().slice(0, 2000) || "(none)"}
</developer_notes>

Draft the reply.`;
}

export function validateReply(r: { guidelines: string[]; storeCodes: string[] }) {
  return (json: unknown): Validation<ReplyDraft> => {
    const errors: string[] = [];
    if (!isObj(json)) return { ok: false, errors: ["answer must be a JSON object"] };
    if (!isStr(json.reply, 40, 3000)) errors.push("reply must be 80-220 words");
    if (!isStrArray(json.checklist, 8, 400) || json.checklist.length < 1) errors.push("checklist must have 1-8 items");
    errors.push(...inventedCitations(allText(json), { guidelines: r.guidelines, storeCodes: r.storeCodes }));
    return errors.length ? { ok: false, errors } : { ok: true, value: json as unknown as ReplyDraft };
  };
}

export function replyCacheKey(orgId: string, rejectionId: string, notes: string, ctx: { provider: string; model: string }): string {
  return createHash("sha256").update(JSON.stringify([REPLY_PROMPT_VERSION, orgId, ctx.provider, ctx.model, rejectionId, notes.trim()])).digest("hex");
}
