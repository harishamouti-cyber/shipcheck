import { getUser } from "@/lib/supabase/server";
import { getProvider } from "@/lib/ai";
import { aiErrorResponse, json } from "@/lib/ai/http";
import { ImportFetchError, importPublicStory } from "@/lib/learning/import";

/** Seconds a hosted function may run (AI answers can take a while). */
export const maxDuration = 60;

/**
 * POST { url, text? } (Okayed staff only) → fetch a public rejection story (or use the pasted text),
 * paraphrase it, and add it to the review queue as a draft. Only our summary and the link are stored.
 */
export async function POST(request: Request) {
  const { supabase, user } = await getUser();
  if (!user) return json(401, { error: "Sign in first." });
  const { data: admin } = await supabase.rpc("is_platform_admin");
  if (admin !== true) return json(404, { error: "Not found." });

  const body = (await request.json().catch(() => ({}))) as { url?: unknown; text?: unknown };
  if (typeof body.url !== "string") return json(400, { error: "Paste the link to the story." });
  const pastedText = typeof body.text === "string" ? body.text : undefined;

  try {
    const draft = await importPublicStory({ provider: getProvider() }, { url: body.url, pastedText });
    const { data, error } = await supabase.rpc("admin_add_public_rejection", {
      p_source_url: draft.sourceUrl,
      p_platform: draft.platform,
      p_guidelines: draft.guidelines,
      p_store_codes: draft.storeCodes,
      p_summary: draft.summary.slice(0, 4000),
      p_root_cause: draft.rootCause.slice(0, 4000),
      p_triggered_by: draft.trigger.slice(0, 4000),
      p_fix: draft.fix.slice(0, 4000),
      p_linked_rule_ids: draft.linkedRuleIds,
    });
    if (error) {
      if (error.code === "23505") return json(409, { error: "That story is already in the queue." });
      return json(500, { error: "Summarised, but couldn't save it. Try again." });
    }
    return json(201, { id: data, via: draft.via });
  } catch (e) {
    if (e instanceof ImportFetchError) return json(422, { error: e.message, manual: e.fetchCode === "manual" || e.fetchCode === "failed", code: e.fetchCode });
    return aiErrorResponse(e);
  }
}
