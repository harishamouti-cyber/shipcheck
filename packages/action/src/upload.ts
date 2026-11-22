import { toUploadPayload, type ScanReport, type UploadMeta, type UploadResult } from "@shipcheck/core";

/** Opt-in: send scan results (never source code) to a ShipCheck dashboard. */
export async function uploadReports(reports: ScanReport[], apiUrl: string, token: string, meta: UploadMeta): Promise<UploadResult> {
  const res = await fetch(`${apiUrl.replace(/\/$/, "")}/api/v1/scans`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}`, "user-agent": "shipcheck-action" },
    body: JSON.stringify(toUploadPayload(reports, meta)),
    signal: AbortSignal.timeout(30_000),
  });
  const text = await res.text();
  let body: { error?: string } & Partial<UploadResult> = {};
  try {
    body = JSON.parse(text);
  } catch {
    // fall through with the raw status
  }
  if (!res.ok) throw new Error(`${res.status}: ${body.error ?? text.slice(0, 200)}`);
  return { scans: body.scans ?? [] };
}
