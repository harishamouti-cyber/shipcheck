import { getUser } from "@/lib/supabase/server";
import { getProvider } from "@/lib/ai";
import { draftReply } from "@/lib/ai/service";
import { aiErrorResponse, json, supabaseRpc } from "@/lib/ai/http";

/** Seconds a hosted function may run (AI answers can take a while). */
export const maxDuration = 60;

/** POST { notes } → draft a Resolution Center reply for a stored rejection and save it. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user } = await getUser();
  if (!user) return json(401, { error: "Sign in first." });
  if (!/^[0-9a-f-]{36}$/.test(id)) return json(404, { error: "Rejection not found." });
  const body = (await request.json().catch(() => ({}))) as { notes?: unknown };
  const notes = typeof body.notes === "string" ? body.notes.slice(0, 2000) : "";

  const { data: r } = await supabase
    .from("rejections")
    .select("id, org_id, platform, guidelines, store_codes, summary, root_cause, fix")
    .eq("id", id)
    .maybeSingle();
  if (!r) return json(404, { error: "Rejection not found." });

  try {
    const result = await draftReply({ provider: getProvider(), rpc: supabaseRpc(supabase) }, r.org_id, r, notes);
    await supabase.from("rejections").update({ reply_draft: result.value.reply }).eq("id", id);
    return json(200, result);
  } catch (e) {
    return aiErrorResponse(e);
  }
}
