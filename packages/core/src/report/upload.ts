import { basename } from "node:path";
import type { ScanReport } from "../types.js";

/** Extra context sent with an opt-in dashboard upload. Never contains source code. */
export type UploadMeta = {
  source: "cli" | "action";
  commitSha?: string;
  branch?: string;
  repo?: string;
  prNumber?: number;
  /** Display name for an app the dashboard hasn't seen yet. */
  appName?: string;
};

export type UploadPayload = {
  reports: ScanReport[];
  meta: UploadMeta;
};

/**
 * Build the body for POST /api/v1/scans. Only scan results leave the machine:
 * the absolute scan path is reduced to its folder or file name.
 */
export function toUploadPayload(reports: ScanReport[], meta: UploadMeta): UploadPayload {
  const clean = Object.fromEntries(Object.entries(meta).filter(([, v]) => v !== undefined && v !== "")) as UploadMeta;
  return {
    // Accepted findings are summarised in notAudited; the full list stays local.
    reports: reports.map(({ accepted: _accepted, ...r }) => ({ ...r, facts: { ...r.facts, root: basename(r.facts.root) } })),
    meta: clean,
  };
}

/** Result returned by the dashboard for each uploaded report. */
export type UploadResult = { scans: { scanId: string; appId: string; url?: string }[] };
