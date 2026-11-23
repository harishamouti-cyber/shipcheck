import type { Rule } from "../../types.js";
import { appleListedNamesFor } from "../../knowledge/apple-sdk-list.js";
import { VERIFIED, type F, limit } from "../helpers.js";

export const IOS_PRIV_003: Rule = {
  id: "IOS-PRIV-003",
  platform: "apple",
  title: "Commonly used SDK ships without a privacy manifest",
  guideline: "Apple third-party SDK requirements",
  storeCodes: ["ITMS-91061"],
  severity: "blocker",
  confidence: "certain",
  fix: "Update the SDK to a version that includes PrivacyInfo.xcprivacy (and a signature if it's a binary framework). Most popular SDKs added one in 2024. If none exists, replace the SDK.",
  sourceUrl: "https://developer.apple.com/support/third-party-SDK-requirements",
  lastVerified: VERIFIED,
  check(facts) {
    const ios = facts.ios;
    // Expo managed: manifests are assembled at prebuild (listed in notAudited instead).
    if (!ios || facts.inputKind === "expo-config") return [];
    const out: F[] = [];
    const unverifiable: { name: string; evidence: (typeof ios.linkedSdks)[number]["evidence"] }[] = [];
    for (const sdk of ios.linkedSdks) {
      const listed = appleListedNamesFor(sdk.name);
      if (!listed.length) continue;
      if (sdk.filesAvailable && sdk.hasPrivacyManifest === false) {
        // Apple's SDK list is enforced for iOS-family uploads; on macOS we only warn.
        const mac = facts.platform === "macos";
        out.push({
          severity: mac ? "warning" : "blocker",
          confidence: mac || sdk.via === "bundle" ? "likely" : "certain",
          message: `${sdk.name}${sdk.version ? ` ${sdk.version}` : ""} is on Apple's list of SDKs that must include a privacy manifest, and none was found in its files.`,
          evidence: [sdk.evidence],
        });
      } else if (!sdk.filesAvailable) {
        unverifiable.push({ name: `${sdk.name}${sdk.version ? ` ${sdk.version}` : ""}`, evidence: sdk.evidence });
      }
    }
    if (unverifiable.length) {
      out.push({
        severity: "info",
        confidence: "likely",
        message: `${unverifiable.length} SDK(s) on Apple's privacy-manifest list are used, but their files aren't in this folder so we can't confirm they ship a manifest: ${unverifiable.map((u) => u.name).join(", ")}. Run \`pod install\` before scanning, or scan the built .ipa to verify.`,
        evidence: limit(unverifiable.map((u) => u.evidence), 5),
      });
    }
    return out;
  },
};
