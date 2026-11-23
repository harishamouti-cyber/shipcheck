import type { Rule } from "../../types.js";
import { IOS_PROTECTED_RESOURCES, IOS_RESOURCE_HINTS } from "../../knowledge/ios-resources.js";
import { SDK_SIGNATURES } from "../../sdk-signatures.js";
import { VERIFIED_P8, type F } from "../helpers.js";

const LEGACY: Record<string, string[]> = {
  NSLocationAlwaysUsageDescription: ["location-always", "location"],
  NSLocationUsageDescription: ["location", "location-always"],
};

export const IOS_PERM_003: Rule = {
  id: "IOS-PERM-003",
  platform: "apple",
  title: "Purpose string for a resource the app doesn't seem to use",
  guideline: "Apple 5.1.1(iii) Data Minimization",
  severity: "info",
  confidence: "likely",
  fix: "If no feature uses this resource, delete the purpose string (for Expo, set the plugin option to false, e.g. microphonePermission: false). Reviewers ask about permissions that don't match a feature. If an SDK or plugin does use it, keep the key and make sure its text explains that feature.",
  sourceUrl: "https://developer.apple.com/app-store/review/guidelines/#data-collection-and-storage",
  lastVerified: VERIFIED_P8,
  check(facts) {
    const ios = facts.ios;
    if (!ios) return [];
    // Only source projects: a compiled binary hides what statically linked SDKs call.
    if (facts.inputKind !== "xcode-project" && facts.inputKind !== "expo-config") return [];
    if (!facts.signals?.codeScanned) return [];
    // Expo project whose config couldn't be read (dynamic app.config.js): we don't know its Info.plist.
    if (facts.inputKind === "expo-config" && !ios.infoPlistPath) return [];
    const deps = ios.allDependencies ?? ios.linkedSdks.map((s) => s.name);
    const trackingSdk = ios.linkedSdks.some((s) => SDK_SIGNATURES.find((g) => g.id === s.id)?.tracking);
    const out: F[] = [];
    for (const [key, value] of Object.entries(ios.infoPlist)) {
      if (!/UsageDescription$/.test(key) || typeof value !== "string" || !value.trim()) continue;
      const ids = LEGACY[key] ?? IOS_PROTECTED_RESOURCES.filter((r) => r.keys.includes(key)).map((r) => r.id);
      if (key === "NSLocationWhenInUseUsageDescription") ids.push("location-always");
      if (!ids.length) continue; // a key we don't model (e.g. local network): don't guess
      const used =
        ios.usesProtectedResources.some((u) => ids.includes(u.key)) ||
        deps.some((d) => ids.some((id) => IOS_RESOURCE_HINTS[id]?.depHint.test(d))) ||
        (ids.includes("tracking") && trackingSdk);
      if (used) continue;
      const label = IOS_PROTECTED_RESOURCES.find((r) => r.id === ids[0])?.label ?? key;
      const at = ios.infoPlistKeyEvidence?.[key] ?? { file: ios.infoPlistPath };
      out.push({
        severity: "info",
        confidence: "likely",
        message: `${key} is set, but no ${label} access was found in your ${(facts.signals.searched.filter((s) => s !== "UI strings").join("/") || "app")} code or in dependency names. Apple asks apps to request only the data they need; remove the key if nothing uses it.`,
        evidence: [{ ...at, detail: `${key} = "${value.slice(0, 100)}"` }],
      });
    }
    return out;
  },
};
