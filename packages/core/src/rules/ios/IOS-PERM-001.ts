import type { Rule } from "../../types.js";
import { protectedResourcesFor } from "../../knowledge/ios-resources.js";
import { VERIFIED, type F, limit } from "../helpers.js";

export const IOS_PERM_001: Rule = {
  id: "IOS-PERM-001",
  platform: "apple",
  // A missing purpose string crashes the app (or blocks the request) wherever it is distributed.
  distribution: "any",
  title: "Protected resource used without a purpose string",
  guideline: "Apple 5.1.1",
  storeCodes: ["ITMS-90683"],
  severity: "blocker",
  confidence: "certain",
  fix: "Add the missing NS…UsageDescription key to Info.plist (or the target's Info tab) with a specific sentence explaining why the app needs this access, e.g. \"Scan receipts with the camera to add expenses automatically.\"",
  sourceUrl: "https://developer.apple.com/documentation/bundleresources/information-property-list/protected-resources",
  lastVerified: VERIFIED,
  check(facts) {
    const ios = facts.ios;
    if (!ios) return [];
    // If we couldn't read any Info.plist or build settings, we can't judge.
    if (facts.inputKind === "xcode-project" && !ios.infoPlistPath && !ios.pbxprojText) return [];
    // Expo project whose config couldn't be read (dynamic app.config.js): we don't know its Info.plist.
    if (facts.inputKind === "expo-config" && !ios.infoPlistPath) return [];
    const out: F[] = [];
    // Mac Catalyst apps keep the iOS purpose-string keys.
    for (const res of protectedResourcesFor(facts.macos?.catalyst ? "ios" : facts.platform)) {
      const uses = ios.usesProtectedResources.filter((u) => u.key === res.id);
      if (!uses.length) continue;
      const missingKeys: string[] = [];
      if (!res.keys.some((k) => hasValue(ios.infoPlist[k]))) missingKeys.push(res.keys[0]!);
      if (res.id === "location-always" && (facts.platform === "ios" || facts.macos?.catalyst) && !hasValue(ios.infoPlist.NSLocationWhenInUseUsageDescription)) missingKeys.push("NSLocationWhenInUseUsageDescription");
      if (!missingKeys.length) continue;
      // Expo modules can add their own purpose strings at prebuild; an SDK-only hint isn't enough there.
      if (facts.inputKind === "expo-config" && uses.every((u) => u.origin === "sdk")) continue;

      const fromCode = uses.some((u) => u.origin === "code");
      const fromBinary = uses.some((u) => u.origin === "binary");
      const fromPlugin = uses.some((u) => u.origin === "plugin");
      const severity = (fromCode || fromBinary || fromPlugin) && !res.missingIsWarning ? "blocker" : "warning";
      const confidence = fromCode ? "certain" : "likely";
      const how = fromCode ? "App code requests" : fromPlugin ? `Your ${facts.framework === "flutter" ? "Dart" : "JavaScript"} code calls a plugin that requests` : fromBinary ? "The app binary references" : "A linked SDK requests";
      out.push({
        severity,
        confidence,
        message: `${how} ${res.label} access, but Info.plist has no ${missingKeys.join(" / ")}. ${res.missingIsWarning ? "The system refuses the request without it." : "Apple's upload validation rejects this and the app crashes when it asks for access."}${res.note ? " " + res.note : ""}`,
        evidence: limit(uses.map((u) => u.evidence), 3),
      });
    }
    return out;
  },
};

function hasValue(v: unknown): boolean {
  return typeof v === "string" && v.trim().length > 0;
}
