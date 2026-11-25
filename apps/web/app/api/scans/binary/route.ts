import { getUser } from "@/lib/supabase/server";
import { PLAN_LIMIT_CODE } from "@/lib/plans";
import { BinaryScanError, parseDistribution, scanUploadedBinary } from "@/lib/scan-binary";

const json = (status: number, body: unknown) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

/** Seconds a hosted function may run (a large build takes a while to scan). */
export const maxDuration = 60;

/**
 * Browser upload of an .ipa/.apk/.aab, a zipped Mac .app or a .pkg. The raw file is the request body (no multipart buffering);
 * it is scanned on the server and deleted before the response is sent. Only findings are stored.
 */
export async function POST(request: Request) {
  const { supabase, user } = await getUser();
  if (!user) return json(401, { error: "Sign in first." });

  const url = new URL(request.url);
  const orgId = url.searchParams.get("org") ?? "";
  const filename = decodeURIComponent(request.headers.get("x-filename") ?? "");
  if (!/^[0-9a-f-]{36}$/.test(orgId)) return json(400, { error: "Missing organization." });

  // RLS: this returns a row only if the user belongs to the org.
  const { data: org } = await supabase.from("organizations").select("id, slug").eq("id", orgId).maybeSingle();
  if (!org) return json(404, { error: "Organization not found." });

  let reports;
  try {
    reports = await scanUploadedBinary(request.body, filename, { distribution: parseDistribution(url.searchParams.get("distribution")) });
  } catch (e) {
    if (e instanceof BinaryScanError) return json(e.status, { error: e.message });
    return json(500, { error: "The scan failed. The file was deleted; please try again." });
  }

  const scans: { scanId: string; appId: string }[] = [];
  for (const report of reports) {
    const { data, error } = await supabase.rpc("ingest_web_scan", { p_org: orgId, p_report: report, p_meta: {} });
    if (error?.code === PLAN_LIMIT_CODE) return json(402, { error: error.message });
    if (error) return json(500, { error: "Scanned, but could not save the results. Try again." });
    scans.push(data as { scanId: string; appId: string });
  }
  return json(201, { scans: scans.map((s) => ({ ...s, url: `/dashboard/${org.slug}/scans/${s.scanId}` })) });
}
