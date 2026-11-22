import { AnthropicProvider } from "./providers/anthropic";
import { DemoProvider } from "./providers/demo";
import type { AiProvider } from "./types";

/**
 * Pick the AI provider from settings, so it can be swapped without code changes:
 *   AI_PROVIDER=anthropic  (needs ANTHROPIC_API_KEY; AI_MODEL defaults to claude-opus-5-5, AI_EFFORT to high)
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
    case "demo":
      return new DemoProvider();
    default:
      return null;
  }
}
