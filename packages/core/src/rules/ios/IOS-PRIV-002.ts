import type { Rule } from "../../types.js";
import { REQUIRED_REASON_CATEGORIES } from "../../knowledge/required-reason.js";
import { VERIFIED, type F, limit } from "../helpers.js";

export const IOS_PRIV_002: Rule = {
  id: "IOS-PRIV-002",
  platform: "apple",
  title: "Required-reason API used but not declared in the privacy manifest",
  guideline: "Apple 5.1.1 / Required reason API",
  storeCodes: ["ITMS-91053"],
  severity: "blocker",
  confidence: "certain",
  fix: "Add an NSPrivacyAccessedAPITypes entry to PrivacyInfo.xcprivacy with the category and at least one approved reason code that matches how the app uses the API.",
  sourceUrl: "https://developer.apple.com/documentation/bundleresources/describing-use-of-required-reason-api",
  lastVerified: VERIFIED,
  check(facts) {
    // Apple requires required-reason API declarations on iOS, iPadOS, tvOS, visionOS and watchOS, not macOS.
    if (facts.platform === "macos") return [];
    const ios = facts.ios;
    // Expo managed: manifests are assembled at prebuild (listed in notAudited instead).
    if (!ios || facts.inputKind === "expo-config") return [];
    const declared = new Map<string, string[]>();
    for (const m of ios.privacyManifests.filter((x) => x.owner === "app")) {
      for (const t of m.data.NSPrivacyAccessedAPITypes ?? []) {
        if (t.NSPrivacyAccessedAPIType) declared.set(t.NSPrivacyAccessedAPIType, [...(declared.get(t.NSPrivacyAccessedAPIType) ?? []), ...(t.NSPrivacyAccessedAPITypeReasons ?? [])]);
      }
    }
    const manifestPath = ios.privacyManifests.find((m) => m.owner === "app")?.path;
    const out: F[] = [];
    for (const cat of REQUIRED_REASON_CATEGORIES) {
      const uses = ios.usesRequiredReasonApis.filter((u) => u.key === cat.key && u.origin !== "sdk");
      const reasons = declared.get(cat.key);
      const reasonList = cat.reasons.map((r) => `${r.code} (${r.summary})`).join("; ");
      if (uses.length && reasons === undefined) {
        out.push({
          severity: "blocker",
          confidence: uses.some((u) => u.origin === "code") ? "certain" : "likely",
          message: `${cat.label} used, but ${cat.key} is not declared in the app's privacy manifest. Valid reasons: ${reasonList}.`,
          evidence: limit(uses.map((u) => u.evidence), 3),
        });
        continue;
      }
      if (reasons !== undefined) {
        if (!reasons.length) {
          out.push({ severity: "blocker", confidence: "certain", message: `${cat.key} is declared with no reason codes. Add at least one: ${reasonList}.`, evidence: [{ file: manifestPath, detail: cat.key }] });
        }
        const valid = new Set(cat.reasons.map((r) => r.code));
        const bad = reasons.filter((r) => !valid.has(r));
        if (bad.length) {
          out.push({ severity: "warning", confidence: "certain", message: `${cat.key} lists reason code(s) Apple doesn't define: ${bad.join(", ")}. Valid: ${reasonList}.`, evidence: [{ file: manifestPath, detail: bad.join(", ") }] });
        }
      }
    }
    return out;
  },
};
