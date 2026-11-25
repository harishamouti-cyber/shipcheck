import { getUser } from "@/lib/supabase/server";
import { getProvider } from "@/lib/ai";
import { parseRejection } from "@/lib/ai/service";
import { aiErrorResponse, json, supabaseRpc } from "@/lib/ai/http";

/** Seconds a hosted function may run (AI answers can take a while). */
export const maxDuration = 60;

/** POST { orgId, text, appId? } → parse a pasted rejection, store a redacted summary, return its id. */
export async function POST(request: Request) {
  const { supabase, user } = await getUser();
  if (!user) return json(401, { error: "Sign in first." });
  const body = (await request.json().catch(() => ({}))) as { orgId?: unknown; text?: unknown; appId?: unknown };
  const orgId = String(body.orgId ?? "");
  const appId = typeof body.appId === "string" && /^[0-9a-f-]{36}$/.test(body.appId) ? body.appId : null;
  if (!/^[0-9a-f-]{36}$/.test(orgId) || typeof body.text !== "string") return json(400, { error: "Paste the rejection message." });

  try {
    const { value } = await parseRejection({ provider: getProvider(), rpc: supabaseRpc(supabase) }, orgId, body.text);
    // The raw email is never stored: only the paraphrased, redacted fields.
    const { data, error } = await supabase
      .from("rejections")
      .insert({
        org_id: orgId,
        app_id: appId,
        platform: value.platform,
        guidelines: value.guidelines,
        store_codes: value.storeCodes,
        summary: value.summary,
        root_cause: value.rootCause,
        triggered_by: value.trigger,
        fix: value.fix,
        linked_rule_ids: value.linkedRuleIds,
        created_by: user.id,
      })
      .select("id")
      .single();
    if (error) return json(500, { error: "Parsed, but couldn't save it. Try again." });
    return json(201, { id: data.id });
  } catch (e) {
    return aiErrorResponse(e);
  }
}
