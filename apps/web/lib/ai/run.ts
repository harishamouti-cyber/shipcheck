import { AiError, type AiProvider, type AiRequest, type AiResponse } from "./types";

export type Validation<T> = { ok: true; value: T } | { ok: false; errors: string[] };

/**
 * Call the provider, parse its JSON, validate it in code, and retry once with the
 * validation errors when the answer is malformed (spec §8: reject and retry).
 */
export async function runStructured<T>(
  provider: AiProvider,
  req: AiRequest,
  validate: (json: unknown) => Validation<T>,
  attempts = 2,
): Promise<{ value: T; response: AiResponse; attempts: number }> {
  let prompt = req.prompt;
  let lastErrors: string[] = [];
  let inputTokens = 0;
  let outputTokens = 0;
  for (let i = 1; i <= attempts; i++) {
    const response = await provider.generate({ ...req, prompt });
    inputTokens += response.inputTokens;
    outputTokens += response.outputTokens;
    let json: unknown;
    try {
      json = JSON.parse(response.text);
    } catch {
      lastErrors = ["the answer was not valid JSON"];
    }
    if (json !== undefined) {
      const v = validate(json);
      if (v.ok) return { value: v.value, response: { ...response, inputTokens, outputTokens }, attempts: i };
      lastErrors = v.errors;
    }
    prompt = `${req.prompt}\n\n<previous_attempt_rejected>\nYour previous answer was rejected for these reasons:\n- ${lastErrors.join("\n- ")}\nAnswer again, following the schema and the citation rules exactly.\n</previous_attempt_rejected>`;
  }
  throw new AiError(`The AI answer didn't pass ShipCheck's checks (${lastErrors.slice(0, 2).join("; ")}).`, "invalid_output");
}

/** Small helpers for hand-written validators. */
export const isStr = (v: unknown, min = 0, max = 10_000): v is string => typeof v === "string" && v.trim().length >= min && v.length <= max;
export const isStrArray = (v: unknown, maxItems = 20, maxLen = 2000): v is string[] =>
  Array.isArray(v) && v.length <= maxItems && v.every((s) => isStr(s, 1, maxLen));
export const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
