import { compareDeclaration, summarize, type DataUse } from "@shipcheck/core";
import { rowToDeclaration, type DeclarationRow } from "./declarations";

export type ShownScore = { score: number; verdict: "GREEN" | "YELLOW" | "RED"; blocker: number; warning: number; info: number; mismatches: number };
type Level = { severity: "blocker" | "warning" | "info"; confidence: "certain" | "likely" };
type ScoredScan = { score: number; verdict: "GREEN" | "YELLOW" | "RED"; blocker_count: number; warning_count: number; info_count: number; distribution?: string | null };

export function storedScore(s: ScoredScan): ShownScore {
  return { score: s.score, verdict: s.verdict, blocker: s.blocker_count, warning: s.warning_count, info: s.info_count, mismatches: 0 };
}

/**
 * A scan's score with its mismatches against a store declaration added, scored exactly like the
 * scan page does. Without a data-use record (scans before Phase 6) or for Mac apps shipped outside
 * the store, the stored score stands.
 */
export function rescore(scan: ScoredScan, dataUse: DataUse | null, levels: Level[], declaration: DeclarationRow): ShownScore {
  if (!dataUse || scan.distribution === "direct") return storedScore(scan);
  const mismatches = compareDeclaration(dataUse, rowToDeclaration(declaration));
  if (!mismatches.length) return storedScore(scan);
  const s = summarize([...levels, ...mismatches].map((f) => ({ ruleId: "", severity: f.severity, confidence: f.confidence, message: "", evidence: [] })));
  return { score: s.score, verdict: s.verdict, blocker: s.blocker, warning: s.warning, info: s.info, mismatches: mismatches.length };
}
