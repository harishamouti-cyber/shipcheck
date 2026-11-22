import type { FindingRow } from "../data";
import { EXPLAIN_SCHEMA, EXPLAIN_SYSTEM, explainCacheKey, explainPrompt, validateExplanation, type Explanation } from "./explain";
import {
  MAX_EMAIL_CHARS,
  REJECTION_SCHEMA,
  REJECTION_SYSTEM,
  REPLY_SCHEMA,
  REPLY_SYSTEM,
  matchRules,
  redact,
  rejectionCacheKey,
  rejectionPrompt,
  replyCacheKey,
  replyPrompt,
  validateRejection,
  validateReply,
  type ParsedRejection,
  type ReplyDraft,
} from "./rejection";
import { runStructured } from "./run";
import { AiError, type AiKind, type AiProvider } from "./types";

/** Database calls the AI service needs (supabase-js rpc, or PGlite in tests). */
export type AiRpc = (fn: "ai_cache_lookup" | "ai_reserve" | "ai_record" | "ai_quota", args: Record<string, unknown>) => Promise<{
  data: unknown;
  error: { code?: string; message: string } | null;
}>;

export type Quota = { plan: string; limit: number | null; used: number; remaining: number | null };
export type AiResult<T> = { value: T; cached: boolean; provider: string; model: string };

async function call(rpc: AiRpc, fn: Parameters<AiRpc>[0], args: Record<string, unknown>) {
  const { data, error } = await rpc(fn, args);
  if (error) {
    if (error.code === "SCLIM") {
      const plan = error.message.match(/for the (\w+) plan/)?.[1];
      throw new AiError(
        `You've used all of this month's AI requests${plan ? ` on the ${plan[0]!.toUpperCase()}${plan.slice(1)} plan` : ""}. Saved answers still work, and the count resets on the 1st.`,
        "limit",
      );
    }
    if (error.code === "42501") throw new AiError("You are not a member of this organization.", "not_found");
    throw new AiError("Could not reach the database. Try again.", "upstream");
  }
  return data;
}

async function cachedOrRun<T>(
  deps: { provider: AiProvider | null; rpc: AiRpc },
  orgId: string,
  kind: Exclude<AiKind, "import">,
  key: (p: AiProvider) => string,
  run: (p: AiProvider) => Promise<{ value: T; response: { provider: string; model: string; inputTokens: number; outputTokens: number } }>,
): Promise<AiResult<T>> {
  const provider = deps.provider;
  if (!provider) throw new AiError("AI explanations aren't set up yet. Add an AI provider key in the server settings.", "not_configured");
  const cacheKey = key(provider);
  const hit = await call(deps.rpc, "ai_cache_lookup", { p_org: orgId, p_kind: kind, p_key: cacheKey });
  if (hit) return { value: hit as T, cached: true, provider: provider.name, model: provider.model };
  await call(deps.rpc, "ai_reserve", { p_org: orgId });
  const { value, response } = await run(provider);
  await call(deps.rpc, "ai_record", {
    p_org: orgId,
    p_kind: kind,
    p_key: cacheKey,
    p_content: value,
    p_provider: response.provider,
    p_model: response.model,
    p_input_tokens: response.inputTokens,
    p_output_tokens: response.outputTokens,
  });
  return { value, cached: false, provider: response.provider, model: response.model };
}

export function explainFinding(
  deps: { provider: AiProvider | null; rpc: AiRpc },
  orgId: string,
  finding: FindingRow,
  ctx: { platform: string; framework: string | null; inputKind: string | null },
): Promise<AiResult<Explanation>> {
  return cachedOrRun(
    deps,
    orgId,
    "explain",
    (p) => explainCacheKey(orgId, finding, { platform: ctx.platform, provider: p.name, model: p.model }),
    (p) =>
      runStructured(
        p,
        { kind: "explain", system: EXPLAIN_SYSTEM, prompt: explainPrompt(finding, ctx), schema: EXPLAIN_SCHEMA, demoKey: finding.rule_id },
        validateExplanation(finding),
      ),
  );
}

export type RejectionResult = ParsedRejection & { linkedRuleIds: string[] };

export async function parseRejection(
  deps: { provider: AiProvider | null; rpc: AiRpc },
  orgId: string,
  emailText: string,
): Promise<AiResult<RejectionResult> & { redacted: string }> {
  const trimmed = emailText.trim();
  if (trimmed.length < 40) throw new AiError("Paste the full rejection message (at least a couple of sentences).", "bad_request");
  if (trimmed.length > MAX_EMAIL_CHARS) throw new AiError(`That's longer than ${MAX_EMAIL_CHARS.toLocaleString()} characters. Paste just the rejection message.`, "bad_request");
  const redacted = redact(trimmed);
  const result = await cachedOrRun(
    deps,
    orgId,
    "parse",
    (p) => rejectionCacheKey(orgId, redacted, { provider: p.name, model: p.model }),
    async (p) => {
      const out = await runStructured(
        p,
        { kind: "parse", system: REJECTION_SYSTEM, prompt: rejectionPrompt(redacted), schema: REJECTION_SCHEMA },
        validateRejection(redacted),
      );
      return { ...out, value: { ...out.value, linkedRuleIds: matchRules(out.value) } };
    },
  );
  return { ...result, redacted };
}

export function draftReply(
  deps: { provider: AiProvider | null; rpc: AiRpc },
  orgId: string,
  rejection: { id: string; platform: string; guidelines: string[]; store_codes: string[]; summary: string; root_cause: string | null; fix: string | null },
  notes: string,
): Promise<AiResult<ReplyDraft>> {
  const r = { platform: rejection.platform, guidelines: rejection.guidelines, storeCodes: rejection.store_codes, summary: rejection.summary, rootCause: rejection.root_cause, fix: rejection.fix };
  return cachedOrRun(
    deps,
    orgId,
    "reply",
    (p) => replyCacheKey(orgId, rejection.id, notes, { provider: p.name, model: p.model }),
    (p) => runStructured(p, { kind: "reply", system: REPLY_SYSTEM, prompt: replyPrompt(r, notes), schema: REPLY_SCHEMA }, validateReply(r)),
  );
}

export async function getQuota(rpc: AiRpc, orgId: string): Promise<Quota> {
  return (await call(rpc, "ai_quota", { p_org: orgId })) as Quota;
}
