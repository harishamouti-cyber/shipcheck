import { PLAN_LIMIT_CODE } from "./plans";
import { validateReport, MAX_REPORTS } from "./report";

export type IngestRpc = (args: { p_org: string; p_report: unknown; p_meta: Record<string, unknown> }) => Promise<{ data: unknown; error: { code?: string; message: string } | null }>;
export const MAX_REPORT_JSON = 4 * 1024 * 1024;

const json = (status: number, body: unknown) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

/**
 * Browser scans: the build was checked on the user's computer, so only the ScanReport JSON arrives.
 * It's untrusted like any upload: validated and size-capped, then saved by the same database
 * function the binary upload uses (which checks the user belongs to the org).
 */
export async function handleWebReport(req: Request, orgSlugOrNull: { id: string; slug: string } | null, ingest: IngestRpc): Promise<Response> {
  if (!orgSlugOrNull) return json(404, { error: "Organization not found." });
  if (!(req.headers.get("content-type") ?? "").includes("application/json")) return json(415, { error: "Send the results as JSON." });
  let text: string;
  try {
    text = await req.text();
  } catch {
    return json(400, { error: "The upload was interrupted." });
  }
  if (text.length > MAX_REPORT_JSON) return json(413, { error: "The results are too large to save." });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return json(400, { error: "The results weren't valid JSON." });
  }
  const raw = (body as { reports?: unknown })?.reports;
  if (!Array.isArray(raw) || !raw.length || raw.length > MAX_REPORTS) return json(400, { error: "No scan results were sent." });
  const scans: { scanId: string; appId: string; url: string }[] = [];
  for (const [i, r] of raw.entries()) {
    const v = validateReport(r, `reports[${i}]`);
    if (!v.ok) return json(400, { error: `These results couldn't be saved (${v.error}).` });
    const { data, error } = await ingest({ p_org: orgSlugOrNull.id, p_report: v.value, p_meta: { scannedIn: "browser" } });
    if (error?.code === PLAN_LIMIT_CODE) return json(402, { error: error.message });
    if (error) return json(error.code === "22023" ? 400 : 500, { error: "Scanned, but could not save the results. Try again." });
    const d = data as { scanId: string; appId: string };
    scans.push({ ...d, url: `/dashboard/${orgSlugOrNull.slug}/scans/${d.scanId}` });
  }
  return json(201, { scans });
}
