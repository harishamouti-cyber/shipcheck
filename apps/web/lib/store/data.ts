import "server-only";
import type { DataUse } from "@shipcheck/core";
import { requireUser } from "../data";
import { sanitizeDataUse, type DeclarationRow } from "./declarations";

/** Reads go through the user's session: RLS decides what comes back. Secrets are never selectable. */

export type ConnectionRow = {
  id: string;
  type: "asc" | "play";
  label: string;
  key_hint: string | null;
  status: "connected" | "error";
  last_error: string | null;
  last_checked_at: string | null;
  created_at: string;
};

const DECL_COLS = "id, store, source, collects_data, data_types, details, created_at";

export async function getStoreConnections(orgId: string): Promise<ConnectionRow[]> {
  const { supabase } = await requireUser();
  const { data } = await supabase
    .from("store_connections")
    .select("id, type, label, key_hint, status, last_error, last_checked_at, created_at")
    .eq("org_id", orgId)
    .order("created_at");
  return (data ?? []) as ConnectionRow[];
}

/** The newest declaration for an app in one store, or null. */
export async function getLatestDeclaration(appId: string, store: DeclarationRow["store"]): Promise<DeclarationRow | null> {
  const { supabase } = await requireUser();
  const { data } = await supabase
    .from("store_declarations")
    .select(DECL_COLS)
    .eq("app_id", appId)
    .eq("store", store)
    .order("created_at", { ascending: false })
    .limit(1);
  return (data?.[0] as DeclarationRow | undefined) ?? null;
}

/** The build's data use saved with a scan (null for scans made before Phase 6). */
export async function getScanDataUse(scanId: string): Promise<DataUse | null> {
  const { supabase } = await requireUser();
  const { data } = await supabase.from("scans").select("data_use:report->dataUse").eq("id", scanId).maybeSingle();
  return sanitizeDataUse((data as { data_use?: unknown } | null)?.data_use);
}

/** Severity and confidence of a scan's stored findings, to re-score it together with declaration mismatches. */
export async function getFindingLevels(scanId: string): Promise<{ severity: "blocker" | "warning" | "info"; confidence: "certain" | "likely" }[]> {
  const { supabase } = await requireUser();
  const { data } = await supabase.from("findings").select("severity, confidence").eq("scan_id", scanId);
  return (data ?? []) as { severity: "blocker" | "warning" | "info"; confidence: "certain" | "likely" }[];
}
