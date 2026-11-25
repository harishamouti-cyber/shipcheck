import type { Rule } from "../../types.js";
import { VERIFIED, type F, limit } from "../helpers.js";

export const IOS_PRIV_001: Rule = {
  id: "IOS-PRIV-001",
  platform: "apple",
  title: "App has no privacy manifest (PrivacyInfo.xcprivacy)",
  guideline: "Apple 5.1.1 / Privacy manifest requirements",
  storeCodes: ["ITMS-91053"],
  severity: "blocker",
  confidence: "certain",
  fix: "In Xcode: File > New > File… > App Privacy, name it PrivacyInfo.xcprivacy, tick your app target, then declare tracking, collected data types and every required-reason API category the app uses.",
  sourceUrl: "https://developer.apple.com/documentation/bundleresources/privacy-manifest-files",
  lastVerified: VERIFIED,
  check(facts) {
    const ios = facts.ios;
    // Expo managed: manifests are assembled at prebuild (listed in notAudited instead).
    if (!ios || facts.inputKind === "expo-config") return [];
    const appManifests = ios.privacyManifests.filter((m) => m.owner === "app");
    const usesRequired = ios.usesRequiredReasonApis.filter((u) => u.origin !== "sdk");
    const out: F[] = [];

    if (!appManifests.length && facts.platform === "macos") {
      // macOS: required-reason declarations don't apply; collected data types are still asked for on all platforms.
      return [{
        severity: "info",
        confidence: "likely",
        message: `No app-level PrivacyInfo.xcprivacy found${facts.inputKind === "xcode-project" ? "" : " (Contents/Resources/PrivacyInfo.xcprivacy)"}. Apple asks apps on all platforms to describe the data they collect there; required-reason API declarations aren't required on macOS.`,
        evidence: [],
      }];
    }
    if (!appManifests.length) {
      const strong = usesRequired.length > 0;
      out.push({
        severity: strong ? "blocker" : "warning",
        confidence: strong ? (usesRequired.some((u) => u.origin === "code") ? "certain" : "likely") : "likely",
        message: strong
          ? `No app-level PrivacyInfo.xcprivacy found, and the app uses required-reason APIs (${[...new Set(usesRequired.map((u) => u.key.replace("NSPrivacyAccessedAPICategory", "")))].join(", ")}). Apple doesn't accept builds that leave these undeclared (ITMS-91053).`
          : "No app-level PrivacyInfo.xcprivacy found. Apple expects every app to describe its data use; it becomes mandatory as soon as you use a required-reason API (UserDefaults counts).",
        evidence: limit(usesRequired.map((u) => u.evidence), 3),
      });
      return out;
    }
    for (const m of appManifests) {
      if (m.inBuild === false) {
        out.push({
          severity: "blocker",
          confidence: "likely",
          message: `${m.path} exists but isn't referenced in the Xcode project, so it won't be copied into the app bundle.`,
          evidence: [{ file: m.path, detail: "not found in project.pbxproj" }],
        });
      }
    }
    return out;
  },
};
