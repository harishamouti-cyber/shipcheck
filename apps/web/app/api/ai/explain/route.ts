import { getUser } from "@/lib/supabase/server";
import { getProvider } from "@/lib/ai";
import { explainFinding, getQuota } from "@/lib/ai/service";
import { aiErrorResponse, json, supabaseRpc } from "@/lib/ai/http";
import type { FindingRow } from "@/lib/data";

/** Seconds a hosted function may run (AI answers can take a while). */
export const maxDuration = 60;

/** POST { findingId } → a plain-English explanation and code fix for one finding. */
export async function POST(request: Request) {
  const { supabase, user } = await getUser();
  if (!user) return json(401, { error: "Sign in first." });
  const body = (await request.json().catch(() => ({}))) as { findingId?: unknown };
  const findingId = Number(body.findingId);
  if (!Number.isSafeInteger(findingId) || findingId <= 0) return json(400, { error: "Missing finding." });

  // RLS: only returns the finding if the user belongs to its organization.
  const { data: f } = await supabase
    .from("findings")
    .select("id, scan_id, org_id, rule_id, severity, confidence, message, file, line, evidence, title, guideline, fix, source_url, store_codes")
    .eq("id", findingId)
    .maybeSingle();
  if (!f) return json(404, { error: "Finding not found." });
  const { data: scan } = await supabase.from("scans").select("framework, input_kind, app_id").eq("id", f.scan_id).single();
  const { data: app } = await supabase.from("apps").select("platform").eq("id", scan?.app_id ?? "").maybeSingle();

  const rpc = supabaseRpc(supabase);
  try {
    const result = await explainFinding({ provider: getProvider(), rpc }, f.org_id, f as unknown as FindingRow, {
      platform: app?.platform ?? "ios",
      framework: scan?.framework ?? null,
      inputKind: scan?.input_kind ?? null,
    });
    return json(200, { ...result, quota: await getQuota(rpc, f.org_id) });
  } catch (e) {
    return aiErrorResponse(e);
  }
}
