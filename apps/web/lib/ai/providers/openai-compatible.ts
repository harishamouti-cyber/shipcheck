import OpenAI from "openai";
import { AiError, type AiProvider, type AiRequest, type AiResponse } from "../types";

export type OpenAICompatibleOptions = {
  baseURL: string;
  apiKey: string;
  model: string;
  /**
   * "json_schema": send response_format json_schema (only for providers that document it).
   * "prompt" (default): put the schema in the system prompt and ask for JSON only.
   * Either way Okayed validates the answer in code and retries once.
   */
  structured?: "json_schema" | "prompt";
  /** Extra headers, e.g. {"X-Runcrate-Log":"off"} so the provider never stores prompts. */
  headers?: Record<string, string>;
  timeoutMs?: number;
  /**
   * Sent as `reasoning_effort`. Reasoning models can think for 20-50 s before a short JSON answer;
   * "low" answered in 6-10 s in our tests with the same quality. Leave unset for providers that reject it.
   */
  reasoningEffort?: "none" | "low" | "medium" | "high";
};

/** Strip ```json fences or stray text around the JSON object some models add. */
export function extractJson(text: string): string {
  const t = text.trim();
  const fenced = t.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenced) return fenced[1]!;
  const start = t.indexOf("{");
  const end = t.lastIndexOf("}");
  return start >= 0 && end > start ? t.slice(start, end + 1) : t;
}

/**
 * Any provider with an OpenAI-compatible chat completions API: runcrate, Vercel AI Gateway,
 * OpenRouter, Together, Groq, OpenAI itself, and others. Selected with AI_PROVIDER=openai-compatible.
 */
export class OpenAICompatibleProvider implements AiProvider {
  readonly name = "openai-compatible";
  readonly model: string;
  private client: OpenAI;
  private structured: "json_schema" | "prompt";
  private reasoningEffort?: OpenAICompatibleOptions["reasoningEffort"];

  constructor(opts: OpenAICompatibleOptions) {
    this.model = opts.model;
    this.structured = opts.structured ?? "prompt";
    this.reasoningEffort = opts.reasoningEffort;
    this.client = new OpenAI({
      apiKey: opts.apiKey,
      baseURL: opts.baseURL,
      defaultHeaders: opts.headers,
      // One short retry: a person is waiting, and serverless hosts cut long requests off.
      timeout: opts.timeoutMs ?? 50_000,
      maxRetries: 1,
    });
  }

  async generate(req: AiRequest): Promise<AiResponse> {
    const system =
      this.structured === "json_schema"
        ? req.system
        : `${req.system}\n\nReply with only one JSON object that matches this JSON Schema. No markdown fences, no text before or after it.\n<schema>\n${JSON.stringify(req.schema)}\n</schema>`;
    let res;
    try {
      res = await this.client.chat.completions.create({
        model: this.model,
        max_tokens: 8000,
        messages: [
          { role: "system", content: system },
          { role: "user", content: req.prompt },
        ],
        ...(this.reasoningEffort ? { reasoning_effort: this.reasoningEffort as "low" } : {}),
        ...(this.structured === "json_schema"
          ? { response_format: { type: "json_schema" as const, json_schema: { name: `okayed_${req.kind}`, schema: req.schema, strict: true } } }
          : {}),
      });
    } catch (e) {
      if (e instanceof OpenAI.AuthenticationError) throw new AiError("The AI provider rejected the API key.", "not_configured");
      if (e instanceof OpenAI.RateLimitError)
        throw new AiError("The AI provider's limit is used up for now (free allowances reset on a schedule). Try again later.", "upstream");
      if (e instanceof OpenAI.APIConnectionTimeoutError) throw new AiError("The AI took too long to answer. Try again in a moment.", "upstream");
      if (e instanceof OpenAI.APIError) throw new AiError(`The AI provider returned an error (${e.status ?? "network"}).`, "upstream");
      throw e;
    }
    const choice = res.choices[0];
    if (choice?.finish_reason === "content_filter") throw new AiError("The AI declined to answer this one.", "refused");
    return {
      text: extractJson(choice?.message?.content ?? ""),
      provider: this.name,
      model: res.model || this.model,
      inputTokens: res.usage?.prompt_tokens ?? 0,
      outputTokens: res.usage?.completion_tokens ?? 0,
    };
  }
}
