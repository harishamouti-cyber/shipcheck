/**
 * "Never invent guideline numbers" (spec §8): any guideline number or store code
 * in an AI answer must be one we gave it. Anything else rejects the answer.
 */

const ITMS = /\bITMS-\d{5}\b/g;
// "Guideline 5.1.1", "guideline 2.3.10", "section 4.2", "Apple 5.1.1(ii)"
const GUIDELINE_REF = /\b(?:guidelines?|section|apple|app review)\s+(\d+(?:\.\d+)+)/gi;

export function numbersIn(text: string): string[] {
  return [...text.matchAll(/\d+(?:\.\d+)+/g)].map((m) => m[0]);
}

export function citedGuidelines(text: string): string[] {
  return [...text.matchAll(GUIDELINE_REF)].map((m) => m[1]!);
}

export function citedStoreCodes(text: string): string[] {
  return text.match(ITMS) ?? [];
}

/** Errors for every guideline number or ITMS code in `text` that isn't allowed. */
export function inventedCitations(text: string, allowed: { guidelines: string[]; storeCodes: string[] }): string[] {
  const okGuidelines = new Set(allowed.guidelines.flatMap((g) => [g, ...numbersIn(g)]));
  const okCodes = new Set(allowed.storeCodes);
  const errors: string[] = [];
  for (const g of new Set(citedGuidelines(text))) {
    // 5.1.1 is fine when 5.1.1(ii) or 5.1 was given; anything else is invented.
    const ok = [...okGuidelines].some((a) => a === g || a.startsWith(`${g}.`) || g.startsWith(`${a}.`));
    if (!ok) errors.push(`cites guideline ${g}, which isn't one of: ${[...okGuidelines].join(", ") || "none"}`);
  }
  for (const c of new Set(citedStoreCodes(text))) {
    if (!okCodes.has(c)) errors.push(`cites ${c}, which isn't one of: ${[...okCodes].join(", ") || "none"}`);
  }
  return errors;
}

/** Collect every string inside a JSON value, for scanning. */
export function allText(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(allText).join("\n");
  if (value && typeof value === "object") return Object.values(value).map(allText).join("\n");
  return "";
}
