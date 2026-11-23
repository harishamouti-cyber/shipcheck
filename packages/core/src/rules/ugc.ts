import type { AppFacts } from "../types.js";
import { limit, names, type F } from "./helpers.js";

/** Shared by IOS-UGC-001 and AND-UGC-001: user-generated content needs reporting and blocking. */
export function ugcFindings(facts: AppFacts, store: string): F[] {
  const s = facts.signals;
  if (!s?.codeScanned || !s.ugc?.length) return [];
  const missing = [!s.ugcReport?.length && "a way to report content", !s.ugcBlock?.length && "a way to block users"].filter(Boolean) as string[];
  if (!missing.length) return [];
  return [{
    severity: "warning",
    confidence: "likely",
    message: `The app lets people post or chat with each other (${names(s.ugc.map((u) => u.name))}), but ${missing.join(" or ")} wasn't found in ${names(s.searched)}. ${store} requires both for user-generated content.`,
    evidence: limit(s.ugc.map((u) => u.evidence), 3),
  }];
}
