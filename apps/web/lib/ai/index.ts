import { AnthropicProvider } from "./providers/anthropic";
import { DemoProvider } from "./providers/demo";
import { OpenAICompatibleProvider } from "./providers/openai-compatible";
import type { AiProvider } from "./types";

/**
 * Pick the AI provider from settings, so it can be swapped without code changes:
 *   AI_PROVIDER=anthropic  (needs ANTHROPIC_API_KEY; AI_MODEL defaults to claude-opus-5-5, AI_EFFORT to high)
 *   AI_PROVIDER=openai-compatible  (any OpenAI-style API: runcrate, Vercel AI Gateway, OpenRouter, …;
 *                          needs AI_BASE_URL, AI_API_KEY, AI_MODEL; optional AI_STRUCTURED_OUTPUT=json_schema, AI_REASONING_EFFORT=low (faster answers from reasoning models),
 *                          AI_EXTRA_HEADERS='{"X-Runcrate-Log":"off"}')
 *   AI_PROVIDER=demo       (pre-written answers, no key, no cost; default in development)
 *   AI_PROVIDER=off        (AI buttons explain that it isn't set up; default in production without a key)
 * To add another provider, implement AiProvider in ./providers and add a case here.
 */
export function getProvider(env: Record<string, string | undefined> = process.env): AiProvider | null {
  const choice = env.AI_PROVIDER ?? (env.ANTHROPIC_API_KEY ? "anthropic" : env.NODE_ENV === "production" ? "off" : "demo");
  switch (choice) {
    case "anthropic": {
      if (!env.ANTHROPIC_API_KEY) return null;
      const effort = (["low", "medium", "high", "xhigh", "max"] as const).find((e) => e === env.AI_EFFORT) ?? "high";
      return new AnthropicProvider(env.AI_MODEL || "claude-opus-5-5", effort, env.ANTHROPIC_API_KEY);
    }
    case "openai-compatible": {
      if (!env.AI_BASE_URL || !env.AI_API_KEY || !env.AI_MODEL) return null;
      if (!/^https:\/\//.test(env.AI_BASE_URL) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(env.AI_BASE_URL)) return null;
      return new OpenAICompatibleProvider({
        baseURL: env.AI_BASE_URL,
        apiKey: env.AI_API_KEY,
        model: env.AI_MODEL,
        structured: env.AI_STRUCTURED_OUTPUT === "json_schema" ? "json_schema" : "prompt",
        headers: parseHeaders(env.AI_EXTRA_HEADERS),
        reasoningEffort: (["none", "low", "medium", "high"] as const).find((e) => e === env.AI_REASONING_EFFORT),
      });
    }
    case "demo":
      return new DemoProvider();
    default:
      return null;
  }
}

function parseHeaders(raw: string | undefined): Record<string, string> | undefined {
  if (!raw) return undefined;
  try {
    const obj = JSON.parse(raw) as unknown;
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return undefined;
    return Object.fromEntries(Object.entries(obj).filter(([k, v]) => /^[\w-]+$/.test(k) && typeof v === "string")) as Record<string, string>;
  } catch {
    return undefined;
  }
}
