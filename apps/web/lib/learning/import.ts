import { allText, inventedCitations, numbersIn } from "../ai/guard";
import { REJECTION_SCHEMA, matchRules, redact, type ParsedRejection } from "../ai/rejection";
import { isObj, isStr, isStrArray, runStructured, type Validation } from "../ai/run";
import { AiError, type AiProvider } from "../ai/types";
import { MAX_TEXT_CHARS, StoryFetchError, checkUrl, fetchStory, type FetchDeps } from "./fetch-story";

/**
 * Public-story importer (spec §7): turn a public rejection story into a draft for the admin queue.
 * We keep only our own paraphrase plus the link. The fetched text is never stored, and an AI answer
 * that copies a run of words from the source is rejected and retried.
 */

export const MIN_STORY_CHARS = 120;
/** Ten words in a row identical to the source counts as copying. */
export const COPY_RUN_WORDS = 10;

export const STORY_SYSTEM = `You read public stories where developers describe an App Store or Google Play rejection (forum threads, Reddit posts, blog posts, GitHub issues) and write ShipCheck's own structured notes about them.

Rules:
- Write everything in your own words. Never copy a sentence or a long phrase from <story>; ShipCheck stores only your paraphrase.
- Copy guideline numbers and store codes exactly as they appear in <story>. Never add a guideline number or code that isn't there, even if you think it applies.
- Leave out every person's name, user name, company name, app name, email address and ID.
- Describe the rejection itself: what the reviewer objected to, what in the app caused it, and what fixed it (or what the developer tried, if it isn't resolved).
- If the story isn't about a store rejection, use platform "unknown" and say so in summary.
- Plain English for a developer. No filler.`;

export function storyPrompt(text: string, title?: string): string {
  return `<story>${title ? `\ntitle: ${title}` : ""}
${text}
</story>

Write the rejection notes.`;
}

const words = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(" ").filter(Boolean);

/** Runs of `n` or more consecutive words that appear verbatim in the source (normalised). */
export function copiedRuns(output: string, source: string, n = COPY_RUN_WORDS): string[] {
  const src = words(source);
  if (src.length < n) return [];
  const shingles = new Set<string>();
  for (let i = 0; i + n <= src.length; i++) shingles.add(src.slice(i, i + n).join(" "));
  const out = words(output);
  const found: string[] = [];
  for (let i = 0; i + n <= out.length; i++) {
    const s = out.slice(i, i + n).join(" ");
    if (shingles.has(s)) {
      found.push(s);
      i += n - 1;
    }
  }
  return found;
}

export function validateStory(redacted: string) {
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
      for (const g of json.guidelines as string[]) if (!redacted.includes(g)) errors.push(`guideline ${g} isn't in the story`);
      for (const c of json.storeCodes as string[]) if (!redacted.includes(c)) errors.push(`code ${c} isn't in the story`);
      const prose = allText([json.summary, json.rootCause, json.trigger, json.fix]);
      errors.push(...inventedCitations(prose, { guidelines: allowedGuidelines, storeCodes: allowedCodes }));
      const copied = copiedRuns(prose, redacted);
      if (copied.length) errors.push(`copies text from the story ("${copied[0]}…"); paraphrase instead`);
    }
    return errors.length ? { ok: false, errors } : { ok: true, value: json as unknown as ParsedRejection };
  };
}

export type StoryDraft = ParsedRejection & { linkedRuleIds: string[]; sourceUrl: string; via: "github-api" | "page" | "pasted" };

/**
 * Fetch (or take the pasted text of) a public story, summarise it with the configured AI provider,
 * and link rules in code. Throws AiError (bad_request for fetch problems, with `manual` when the
 * admin should paste the text instead).
 */
export async function importPublicStory(
  deps: { provider: AiProvider | null; fetch?: FetchDeps },
  input: { url: string; pastedText?: string },
): Promise<StoryDraft> {
  let url: URL;
  try {
    url = checkUrl(input.url);
  } catch (e) {
    throw new AiError((e as Error).message, "bad_request");
  }
  if (!deps.provider) throw new AiError("AI isn't set up yet. Add an AI provider key in the server settings.", "not_configured");

  let text: string;
  let title = "";
  let via: StoryDraft["via"];
  const pasted = input.pastedText?.trim();
  if (pasted) {
    text = pasted.slice(0, MAX_TEXT_CHARS);
    via = "pasted";
  } else {
    try {
      const story = await fetchStory(url.toString(), deps.fetch);
      text = story.text;
      title = story.title;
      via = story.via;
      url = new URL(story.url);
    } catch (e) {
      if (e instanceof StoryFetchError) throw new ImportFetchError(e.message, e.code);
      throw e;
    }
  }
  if (text.length < MIN_STORY_CHARS) {
    throw new ImportFetchError("There isn't enough text on that page to summarise. Paste the story text instead.", "manual");
  }

  const redacted = redact(text);
  const { value } = await runStructured(
    deps.provider,
    { kind: "import", system: STORY_SYSTEM, prompt: storyPrompt(redacted, title ? redact(title) : undefined), schema: REJECTION_SCHEMA },
    validateStory(redacted),
  );
  return { ...value, linkedRuleIds: matchRules(value), sourceUrl: url.toString(), via };
}

/** A fetch problem, shown to the admin. `manual` means: paste the text yourself. */
export class ImportFetchError extends AiError {
  constructor(
    message: string,
    readonly fetchCode: "blocked" | "manual" | "failed",
  ) {
    super(message, "bad_request");
  }
}
