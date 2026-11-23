import "server-only";
import { requireUser, type ScanRow } from "../data";
import { sanitizeDataUse, type DeclarationRow } from "./declarations";
import { rescore, storedScore, type ShownScore } from "./rescore";

export { storedScore, type ShownScore };

const DECL_COLS = "id, app_id, store, source, collects_data, data_types, details, created_at";

/** Newest declaration per app for the store each app ships to (one query for the whole list). */
export async function getLatestDeclarations(apps: { id: string; platform: string }[]): Promise<Map<string, DeclarationRow>> {
  const out = new Map<string, DeclarationRow>();
  if (!apps.length) return out;
  const { supabase } = await requireUser();
  const { data } = await supabase
    .from("store_declarations")
    .select(DECL_COLS)
    .in("app_id", apps.map((a) => a.id))
    .order("created_at", { ascending: false })
    .limit(1000);
  const storeOf = new Map(apps.map((a) => [a.id, a.platform === "android" ? "google_play" : "app_store"]));
  for (const row of (data ?? []) as (DeclarationRow & { app_id: string })[]) {
    if (row.store === storeOf.get(row.app_id) && !out.has(row.app_id)) out.set(row.app_id, row);
  }
  return out;
}

/**
 * Scores as the scan page shows them: stored findings plus mismatches with the app's current
 * store declaration. Scans of apps without a declaration keep their stored score (no extra queries).
 */
export async function liveScores(scans: ScanRow[], declarations: Map<string, DeclarationRow>): Promise<Map<string, ShownScore>> {
  const out = new Map<string, ShownScore>(scans.map((s) => [s.id, storedScore(s)]));
  const todo = scans.filter((s) => declarations.has(s.app_id) && s.distribution !== "direct");
  if (!todo.length) return out;
  const { supabase } = await requireUser();
  const ids = todo.map((s) => s.id);
  const [{ data: uses }, { data: levels }] = await Promise.all([
    supabase.from("scans").select("id, data_use:report->dataUse").in("id", ids),
    supabase.from("findings").select("scan_id, severity, confidence").in("scan_id", ids).limit(20000),
  ]);
  const useById = new Map(((uses ?? []) as { id: string; data_use: unknown }[]).map((u) => [u.id, sanitizeDataUse(u.data_use)]));
  const levelsById = new Map<string, { severity: "blocker" | "warning" | "info"; confidence: "certain" | "likely" }[]>();
  for (const l of (levels ?? []) as { scan_id: string; severity: "blocker" | "warning" | "info"; confidence: "certain" | "likely" }[]) {
    levelsById.set(l.scan_id, [...(levelsById.get(l.scan_id) ?? []), l]);
  }
  for (const s of todo) out.set(s.id, rescore(s, useById.get(s.id) ?? null, levelsById.get(s.id) ?? [], declarations.get(s.app_id)!));
  return out;
}
