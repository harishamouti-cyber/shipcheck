import { validateMeta, validateReport, MAX_REPORTS } from "./report";
import { PLAN_LIMIT_CODE } from "./plans";
import { looksLikeToken } from "./tokens";

/** Postgres-style error as returned by supabase-js (`code` is the SQLSTATE). */
export type RpcError = { code?: string; message: string };
export type Rpc = (fn: "ingest_scan_with_token", args: Record<string, unknown>) => Promise<{ data: unknown; error: RpcError | null }>;

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

/**
 * POST /api/v1/scans — the CLI and GitHub Action upload ScanReport JSON here with
 * `Authorization: Bearer sc_...`. The token decides the organization; the database
 * function checks it, so this handler never needs elevated database keys.
 */
export async function handleScanUpload(req: Request, rpc: Rpc, opts: { appUrl?: string } = {}): Promise<Response> {
  const auth = req.headers.get("authorization") ?? "";
  const token = auth.match(/^Bearer\s+(\S+)$/i)?.[1];
  if (!token) return json(401, { error: "Missing API token. Send: Authorization: Bearer <token>" });
  if (!looksLikeToken(token)) return json(401, { error: "Invalid or revoked API token" });

  if (!(req.headers.get("content-type") ?? "").includes("application/json"))
    return json(415, { error: "Send the report as application/json" });
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > MAX_UPLOAD_BYTES) return json(413, { error: "Report is larger than 5 MB" });

  let body: unknown;
  try {
    const text = await req.text();
    if (text.length > MAX_UPLOAD_BYTES) return json(413, { error: "Report is larger than 5 MB" });
    body = JSON.parse(text);
  } catch {
    return json(400, { error: "Body is not valid JSON" });
  }
  if (typeof body !== "object" || body === null) return json(400, { error: "Body must be an object" });
  const b = body as { report?: unknown; reports?: unknown; meta?: unknown };
  const rawReports = Array.isArray(b.reports) ? b.reports : b.report !== undefined ? [b.report] : null;
  if (!rawReports || rawReports.length === 0) return json(400, { error: "Body needs `reports` (array) or `report`" });
  if (rawReports.length > MAX_REPORTS) return json(400, { error: `At most ${MAX_REPORTS} reports per upload` });

  const meta = validateMeta(b.meta);
  if (!meta.ok) return json(400, { error: meta.error });
  const reports = [];
  for (const [i, r] of rawReports.entries()) {
    const v = validateReport(r, `reports[${i}]`);
    if (!v.ok) return json(400, { error: v.error });
    reports.push(v.value);
  }

  const { source, ...rest } = meta.value;
  const scans: { scanId: string; appId: string; url?: string }[] = [];
  for (const report of reports) {
    const { data, error } = await rpc("ingest_scan_with_token", { p_token: token, p_report: report, p_source: source, p_meta: rest });
    if (error) {
      if (error.code === PLAN_LIMIT_CODE) return json(402, { error: error.message, ...(scans.length ? { scans } : {}) });
      if (error.code === "28000") return json(401, { error: "Invalid or revoked API token" });
      if (error.code === "22023" || error.code === "22P02" || error.code === "23514")
        return json(400, { error: `Report rejected: ${error.message}` });
      return json(500, { error: "Could not save the scan. Try again." });
    }
    const d = data as { scanId: string; appId: string; orgId: string };
    scans.push({
      scanId: d.scanId,
      appId: d.appId,
      url: opts.appUrl ? `${opts.appUrl.replace(/\/$/, "")}/scans/${d.scanId}` : undefined,
    });
  }
  return json(201, { scans });
}
