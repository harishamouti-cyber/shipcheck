import type { DataUse, DataUseSource, StoreDeclaration } from "@shipcheck/core";

export type DeclarationRow = {
  id: string;
  store: "app_store" | "google_play";
  source: "manual" | "csv" | "asc";
  collects_data: boolean;
  data_types: string[];
  details: { file?: string; shared?: string[]; warnings?: string[] } | null;
  created_at: string;
};

export function rowToDeclaration(row: DeclarationRow): StoreDeclaration {
  return {
    source: row.source,
    collectsData: row.collects_data,
    dataTypes: row.data_types,
    shared: row.details?.shared,
    file: row.details?.file,
  };
}

const isStr = (v: unknown, max: number): v is string => typeof v === "string" && v.length > 0 && v.length <= max;
const KINDS = ["app-manifest", "sdk-manifest", "sdk", "permission"];

/**
 * Uploaded reports are untrusted: keep only a well-formed, bounded DataUse (SDK and data-type
 * names, evidence file/line). Returns null when there's nothing usable.
 */
export function sanitizeDataUse(input: unknown): DataUse | null {
  if (!input || typeof input !== "object") return null;
  const d = input as { store?: unknown; sources?: unknown };
  if (d.store !== "app_store" && d.store !== "google_play") return null;
  if (!Array.isArray(d.sources)) return null;
  const sources: DataUseSource[] = [];
  for (const s of d.sources.slice(0, 200)) {
    if (!s || typeof s !== "object") continue;
    const o = s as Record<string, unknown>;
    if (!isStr(o.kind, 20) || !KINDS.includes(o.kind) || !isStr(o.name, 200) || !Array.isArray(o.dataTypes)) continue;
    const types = o.dataTypes.filter((t): t is string => isStr(t, 64) && /^[A-Za-z0-9_]+$/.test(t)).slice(0, 60);
    if (!types.length) continue;
    const ev = (o.evidence && typeof o.evidence === "object" ? o.evidence : {}) as Record<string, unknown>;
    sources.push({
      kind: o.kind as DataUseSource["kind"],
      name: o.name,
      dataTypes: types,
      evidence: {
        file: isStr(ev.file, 1000) ? ev.file : undefined,
        line: typeof ev.line === "number" && Number.isInteger(ev.line) && ev.line >= 0 ? ev.line : undefined,
        detail: isStr(ev.detail, 500) ? ev.detail : undefined,
      },
      verified: o.verified === true,
      docs: isStr(o.docs, 2000) && /^https:\/\//.test(o.docs) ? o.docs : undefined,
    });
  }
  return { store: d.store, sources };
}
