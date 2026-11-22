import Anthropic from "@anthropic-ai/sdk";
import { AiError, type AiProvider, type AiRequest, type AiResponse } from "../types";

type Effort = "low" | "medium" | "high" | "xhigh" | "max";

/**
 * Claude via the official SDK, with structured output (JSON schema) and the
 * server-side refusal fallback. Used when AI_PROVIDER=anthropic.
 */
export class AnthropicProvider implements AiProvider {
  readonly name = "anthropic";
  private client: Anthropic;

  constructor(
    readonly model = "claude-opus-5-5",
    private effort: Effort = "high",
    apiKey = process.env.ANTHROPIC_API_KEY,
  ) {
    this.client = new Anthropic({ apiKey, timeout: 120_000, maxRetries: 2 });
  }

  async generate(req: AiRequest): Promise<AiResponse> {
    let message;
    try {
      message = await this.client.beta.messages.create({
        model: this.model,
        max_tokens: 8000,
        system: req.system,
        messages: [{ role: "user", content: req.prompt }],
        thinking: { type: "adaptive" },
        output_config: { effort: this.effort, format: { type: "json_schema", schema: req.schema } },
        // If a safety classifier declines, the API retries on a fallback model inside the same call.
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
      });
    } catch (e) {
      if (e instanceof Anthropic.AuthenticationError) throw new AiError("The AI provider rejected the API key.", "not_configured");
      if (e instanceof Anthropic.RateLimitError) throw new AiError("The AI provider is busy. Try again in a minute.", "upstream");
      if (e instanceof Anthropic.APIError) throw new AiError(`The AI provider returned an error (${e.status ?? "network"}).`, "upstream");
      throw e;
    }
    if (message.stop_reason === "refusal") throw new AiError("The AI declined to answer this one.", "refused");
    const text = message.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    return {
      text,
      provider: this.name,
      model: message.model,
      inputTokens: message.usage.input_tokens,
      outputTokens: message.usage.output_tokens,
    };
  }
}
