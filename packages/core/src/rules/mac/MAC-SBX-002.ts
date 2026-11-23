import type { Rule } from "../../types.js";
import { VERIFIED_P9, type F, limit, names } from "../helpers.js";

export const MAC_SBX_002: Rule = {
  id: "MAC-SBX-002",
  platform: "macos",
  title: "Uses App Sandbox temporary-exception entitlements",
  guideline: "Apple 2.4.5(i) / App Sandbox information",
  severity: "warning",
  confidence: "certain",
  fix: "Remove each temporary exception you can replace with a standard entitlement (user-selected files, security-scoped bookmarks, scripting-targets…). For the ones you keep, give App Store Connect the usage information Apple asks for: why the app needs it and what it enables. If it works around a missing sandbox feature, file a Feedback Assistant report and include the ID.",
  sourceUrl: "https://developer.apple.com/help/app-store-connect/reference/app-uploads/app-sandbox-information",
  lastVerified: VERIFIED_P9,
  check(facts) {
    const list = facts.macos?.temporaryExceptionEntitlements ?? [];
    if (!list.length) return [];
    const keys = [...new Set(list.map((t) => t.key.replace("com.apple.security.temporary-exception.", "")))];
    const out: F = {
      severity: "warning",
      confidence: "certain",
      message: `The app uses ${keys.length} temporary-exception ${keys.length === 1 ? "entitlement" : "entitlements"} (${names(keys, 4)}). Apple needs usage information for each one, and App Review questions exceptions that a standard entitlement could replace.`,
      evidence: limit(list.map((t) => t.evidence), 5),
    };
    return [out];
  },
};
