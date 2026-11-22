/** One structured-JSON request to whichever AI provider is configured. AI never decides pass/fail. */
/** "import" is the admin-only public-story importer; it has no org, cache or monthly quota. */
export type AiKind = "explain" | "parse" | "reply" | "import";

export type AiRequest = {
  kind: AiKind;
  system: string;
  prompt: string;
  /** JSON Schema the answer must follow (also validated in code after the call). */
  schema: Record<string, unknown>;
  /** Lets the demo provider answer without a model. */
  demoKey?: string;
};

export type AiResponse = {
  /** Raw text the model returned; parsed and validated by the caller. */
  text: string;
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
};

export interface AiProvider {
  readonly name: string;
  readonly model: string;
  generate(req: AiRequest): Promise<AiResponse>;
}

export class AiError extends Error {
  constructor(
    message: string,
    readonly code: "not_configured" | "limit" | "invalid_output" | "refused" | "upstream" | "not_found" | "bad_request",
  ) {
    super(message);
  }
}
