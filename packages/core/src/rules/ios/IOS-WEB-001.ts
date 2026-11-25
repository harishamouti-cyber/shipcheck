import type { Rule } from "../../types.js";
import { limit, VERIFIED_P11 } from "../helpers.js";

export const IOS_WEB_001: Rule = {
  id: "IOS-WEB-001",
  platform: "ios",
  title: "Uses UIWebView, which Apple no longer accepts",
  guideline: "Apple 2.5.1",
  storeCodes: ["ITMS-90809"],
  severity: "blocker",
  confidence: "certain",
  fix: "Replace UIWebView with WKWebView. If it comes from an SDK (the evidence shows which), update the SDK or remove it.",
  sourceUrl: "https://developer.apple.com/documentation/uikit/uiwebview",
  lastVerified: VERIFIED_P11,
  check(facts) {
    const use = facts.ios?.uiWebView ?? [];
    if (!use.length) return [];
    const built = facts.inputKind === "ipa";
    return [{
      severity: "blocker",
      confidence: built ? "certain" : "likely",
      message: `${built ? "The build references" : "The code uses"} UIWebView. App Store Connect rejects new apps and updates that use it (ITMS-90809).`,
      evidence: limit(use),
    }];
  },
};
