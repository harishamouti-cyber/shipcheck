import type { Rule } from "../../types.js";
import { VERIFIED_P11 } from "../helpers.js";

export const IOS_ICON_001: Rule = {
  id: "IOS-ICON-001",
  platform: "ios",
  title: "App Store icon is missing or transparent",
  guideline: "App Store Connect upload validation",
  storeCodes: ["ITMS-90717", "ITMS-90704"],
  severity: "blocker",
  confidence: "likely",
  fix: "Export the 1024×1024 icon as a PNG without an alpha channel (in Preview: File > Export and untick Alpha) and put it in the App Store slot of the AppIcon set.",
  sourceUrl: "https://developer.apple.com/design/human-interface-guidelines/app-icons",
  lastVerified: VERIFIED_P11,
  check(facts) {
    const icon = facts.ios?.appIcon;
    if (!icon || facts.platform !== "ios") return [];
    if (icon.problem === "missing")
      return [{ severity: "blocker", confidence: "likely", message: `The app icon set ${icon.name} has no 1024×1024 App Store icon. App Store Connect rejects builds without one (ITMS-90704).`, evidence: [icon.evidence] }];
    if (icon.problem === "alpha")
      return [{ severity: "blocker", confidence: "likely", message: "The 1024×1024 App Store icon is partly transparent. App Store Connect doesn't accept icons with transparency (ITMS-90717).", evidence: [icon.evidence] }];
    if (icon.problem === "size")
      return [{ severity: "blocker", confidence: "likely", message: `The App Store icon is ${icon.size} pixels; it must be 1024×1024 (ITMS-90704).`, evidence: [icon.evidence] }];
    return [];
  },
};
