import type { Rule } from "../../types.js";
import { VERIFIED } from "../helpers.js";

export const IOS_EXP_001: Rule = {
  id: "IOS-EXP-001",
  platform: "apple",
  title: "Export compliance key missing (ITSAppUsesNonExemptEncryption)",
  guideline: "App Store Connect export compliance",
  severity: "info",
  confidence: "certain",
  fix: "Add ITSAppUsesNonExemptEncryption to Info.plist. Set it to NO if the app only uses HTTPS / Apple's built-in encryption; otherwise set YES and upload your export documentation.",
  sourceUrl: "https://developer.apple.com/documentation/security/complying-with-encryption-export-regulations",
  lastVerified: VERIFIED,
  check(facts) {
    const ios = facts.ios;
    if (!ios) return [];
    if (facts.inputKind === "xcode-project" && !ios.infoPlistPath && !ios.pbxprojText) return [];
    if (facts.inputKind === "expo-config" && !ios.infoPlistPath) return [];
    if ("ITSAppUsesNonExemptEncryption" in ios.infoPlist) return [];
    return [{
      severity: "info",
      confidence: "certain",
      message: "Info.plist doesn't set ITSAppUsesNonExemptEncryption, so every upload stops at a manual export-compliance question in App Store Connect / TestFlight.",
      evidence: [{ file: ios.infoPlistPath, detail: "key not present" }],
    }];
  },
};
