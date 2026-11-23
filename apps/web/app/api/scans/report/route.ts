import { getUser } from "@/lib/supabase/server";
import { handleWebReport } from "@/lib/web-report-upload";

/** Results of a build scanned in the browser (the file itself never reaches the server). */
export async function POST(request: Request) {
  const { supabase, user } = await getUser();
  if (!user) return Response.json({ error: "Sign in first." }, { status: 401 });
  const orgId = new URL(request.url).searchParams.get("org") ?? "";
  if (!/^[0-9a-f-]{36}$/.test(orgId)) return Response.json({ error: "Missing organization." }, { status: 400 });
  // RLS: this returns a row only if the user belongs to the org.
  const { data: org } = await supabase.from("organizations").select("id, slug").eq("id", orgId).maybeSingle();
  return handleWebReport(request, org, async (args) => {
    const { data, error } = await supabase.rpc("ingest_web_scan", args);
    return { data, error: error ? { code: error.code, message: error.message } : null };
  });
}
