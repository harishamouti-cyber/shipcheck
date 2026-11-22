import type { Rule } from "../../types.js";
import { buildDataUse } from "../../declarations/data-use.js";
import { compareDeclaration, mismatchFinding } from "../../declarations/compare.js";


export const IOS_PRIV_005: Rule = {
  id: "IOS-PRIV-005",
  platform: "apple",
  title: "Data the build collects is missing from the App Store privacy label",
  guideline: "Apple 5.1.2 / App Privacy details",
  severity: "blocker",
  confidence: "certain",
  fix: "In App Store Connect open your app → App Privacy, add each missing data type with its purpose (and whether it's linked to the user or used for tracking), then publish the label. If an SDK collects it, check the SDK's privacy manifest or docs for the right answers. Or stop collecting it.",
  sourceUrl: "https://developer.apple.com/app-store/app-privacy-details/",
  lastVerified: "2026-11-23",
  check(facts) {
    const decl = facts.storeDeclarations?.appStore;
    if (!decl || !facts.ios) return [];
    const use = buildDataUse(facts);
    if (!use) return [];
    return compareDeclaration(use, decl).map((m) => mismatchFinding(m, decl));
  },
};
