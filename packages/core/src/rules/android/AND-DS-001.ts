import type { Rule } from "../../types.js";
import { buildDataUse } from "../../declarations/data-use.js";
import { compareDeclaration, mismatchFinding } from "../../declarations/compare.js";


export const AND_DS_001: Rule = {
  id: "AND-DS-001",
  platform: "android",
  title: "Data the build collects is missing from the Google Play Data safety form",
  guideline: "Play: User Data policy (Data safety section)",
  severity: "blocker",
  confidence: "certain",
  fix: "In Play Console open App content → Data safety, add each missing data type (collected and/or shared, with its purposes), and submit the form. For SDKs, use the vendor's Data safety guidance. Or remove the SDK or permission.",
  sourceUrl: "https://support.google.com/googleplay/android-developer/answer/10787469",
  lastVerified: "2026-11-23",
  check(facts) {
    const decl = facts.storeDeclarations?.googlePlay;
    if (!decl || !facts.android) return [];
    const use = buildDataUse(facts);
    if (!use) return [];
    return compareDeclaration(use, decl).map((m) => mismatchFinding(m, decl));
  },
};
