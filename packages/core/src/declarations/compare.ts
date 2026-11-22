import type { Confidence, DataUse, DataUseSource, Evidence, Finding, Severity, StoreDeclaration } from "../types.js";
import { appleLabel } from "./apple-types.js";
import { PLAY_EQUIVALENT, playLabel } from "./play-types.js";

/** A data type the build handles that the store declaration leaves out. */
export type Mismatch = {
  store: DataUse["store"];
  dataType: string;
  label: string;
  severity: Severity;
  confidence: Confidence;
  sources: DataUseSource[];
};

const RANK = { "sdk-manifest": 0, "app-manifest": 0, sdk: 1, permission: 2 } as const;

/** How sure we are that the build collects this type, from its strongest source. */
function strength(sources: DataUseSource[]): { severity: Severity; confidence: Confidence } {
  if (sources.some((s) => s.kind === "sdk-manifest" || s.kind === "app-manifest")) return { severity: "blocker", confidence: "certain" };
  if (sources.some((s) => s.kind === "sdk" && s.verified)) return { severity: "blocker", confidence: "likely" };
  return { severity: "warning", confidence: "likely" };
}

function covered(store: DataUse["store"], type: string, declared: Set<string>): boolean {
  if (declared.has(type)) return true;
  if (store === "google_play") return PLAY_EQUIVALENT.some((g) => g.includes(type) && g.some((t) => declared.has(t)));
  return false;
}

export function compareDeclaration(use: DataUse, decl: StoreDeclaration): Mismatch[] {
  const declared = new Set(decl.collectsData ? decl.dataTypes : []);
  const missing = new Map<string, DataUseSource[]>();
  for (const src of use.sources) {
    for (const t of src.dataTypes) {
      if (covered(use.store, t, declared)) continue;
      const list = missing.get(t) ?? [];
      list.push(src);
      missing.set(t, list);
    }
  }
  const label = use.store === "app_store" ? appleLabel : playLabel;
  const out: Mismatch[] = [...missing].map(([dataType, sources]) => ({
    store: use.store,
    dataType,
    label: label(dataType),
    ...strength(sources),
    sources: [...sources].sort((a, b) => RANK[a.kind] - RANK[b.kind]),
  }));
  const sev = { blocker: 0, warning: 1, info: 2 };
  return out.sort((a, b) => sev[a.severity] - sev[b.severity] || (a.confidence === b.confidence ? 0 : a.confidence === "certain" ? -1 : 1) || a.label.localeCompare(b.label));
}

const listJoin = (a: string[]) => (a.length <= 1 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`);
const verb = (names: string[], one: string, many: string) => (names.length > 1 ? many : one);

export function mismatchMessage(m: Mismatch, decl: StoreDeclaration): string {
  const where = m.store === "app_store" ? "App Store privacy label" : "Google Play Data safety form";
  const it = decl.collectsData ? "it" : `"${m.label}"`;
  const lead = decl.collectsData ? `"${m.label}" isn't in your ${where}` : `Your ${where} says the app collects no data`;
  const names = (kind: DataUseSource["kind"], verified?: boolean) =>
    m.sources.filter((s) => s.kind === kind && (verified === undefined || !!s.verified === verified)).map((s) => s.name);

  const parts: string[] = [];
  if (m.sources.some((s) => s.kind === "app-manifest")) parts.push(`your app's own privacy manifest lists ${it}`);
  const manifests = names("sdk-manifest");
  if (manifests.length) parts.push(`${listJoin(manifests)} ${verb(manifests, "lists", "list")} ${it} in ${verb(manifests, "its", "their")} privacy manifest`);
  const verified = names("sdk", true);
  if (verified.length) parts.push(`${listJoin(verified)} ${verb(verified, "collects", "collect")} ${it} by default (per ${verb(verified, "its", "their")} own docs)`);
  const typical = names("sdk", false);
  if (typical.length) parts.push(`${listJoin(typical)} typically ${verb(typical, "collects", "collect")} ${it}`);
  if (parts.length) return `${lead}, but ${parts.join("; ")}.`;

  const perms = names("permission");
  return `${lead}, but the app can read ${decl.collectsData ? "this data" : `"${m.label}"`} through the ${listJoin(perms)} permission${perms.length > 1 ? "s" : ""}. If it ever leaves the device (sent to your server or an SDK), declare it; if it stays on the device, you can ignore this.`;
}

export function mismatchFinding(m: Mismatch, decl: StoreDeclaration): Omit<Finding, "ruleId"> {
  const evidence: Evidence[] = m.sources.slice(0, 5).map((s) => ({ ...s.evidence, detail: s.evidence.detail ?? s.name }));
  if (decl.file) evidence.push({ file: decl.file, detail: `declared: ${decl.collectsData ? decl.dataTypes.length + " data types" : "no data collected"}` });
  return { severity: m.severity, confidence: m.confidence, message: mismatchMessage(m, decl), evidence };
}
