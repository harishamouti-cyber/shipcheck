import type { Rule } from "../../types.js";
import { GUIDELINES_URL, VERIFIED_P9, limit, names } from "../helpers.js";

export const MAC_UPD_001: Rule = {
  id: "MAC-UPD-001",
  platform: "macos",
  title: "Includes its own auto-updater",
  guideline: "Apple 2.4.5(vii)",
  severity: "blocker",
  confidence: "certain",
  fix: "Remove Sparkle (or the other updater) from the Mac App Store build: the store delivers updates. If you also sell outside the store, use a separate build configuration or target that links the updater only for the direct-download version, and drop SUFeedURL from the store build's Info.plist.",
  sourceUrl: GUIDELINES_URL,
  lastVerified: VERIFIED_P9,
  check(facts) {
    const ups = facts.macos?.autoUpdaters ?? [];
    if (!ups.length) return [];
    const strong = ups.some((u) => u.via !== "code" && u.via !== "binary") || ups.some((u) => u.evidence.detail?.includes(".framework is bundled"));
    return [{
      severity: "blocker",
      confidence: strong ? "certain" : "likely",
      message: `The app includes ${names(ups.map((u) => u.name))}. Mac App Store apps must get updates only through the Mac App Store; other update mechanisms are not allowed.`,
      evidence: limit(ups.map((u) => u.evidence), 4),
    }];
  },
};
