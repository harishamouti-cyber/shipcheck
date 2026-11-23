import type { Rule } from "../../types.js";
import { SDK_SIGNATURES } from "../../sdk-signatures.js";
import { VERIFIED_P8, type F, limit, names } from "../helpers.js";

export const IOS_PRIV_004: Rule = {
  id: "IOS-PRIV-004",
  platform: "apple",
  title: "Tracking SDK without App Tracking Transparency set up",
  guideline: "Apple 5.1.2(i) / App Tracking Transparency",
  severity: "warning",
  confidence: "likely",
  fix: "If the app uses these SDKs for personalised ads, ad measurement or sharing data with data brokers, add NSUserTrackingUsageDescription, call ATTrackingManager.requestTrackingAuthorization before tracking, and set NSPrivacyTracking = true with NSPrivacyTrackingDomains in PrivacyInfo.xcprivacy. If you only use them without tracking (e.g. non-personalised ads, deep links), turn tracking off in the SDK and you can ignore this.",
  sourceUrl: "https://developer.apple.com/app-store/user-privacy-and-data-use/",
  lastVerified: VERIFIED_P8,
  check(facts) {
    const ios = facts.ios;
    if (!ios) return [];
    // Expo project whose config couldn't be read (dynamic app.config.js): we don't know its Info.plist.
    if (facts.inputKind === "expo-config" && !ios.infoPlistPath) return [];
    const trackers = ios.linkedSdks.filter((s) => SDK_SIGNATURES.find((g) => g.id === s.id)?.tracking);
    if (!trackers.length) return [];
    const sdkNames = names(trackers.map((t) => SDK_SIGNATURES.find((g) => g.id === t.id)!.name));
    const attKey = typeof ios.infoPlist.NSUserTrackingUsageDescription === "string" && ios.infoPlist.NSUserTrackingUsageDescription.trim().length > 0;
    const out: F[] = [];
    if (!attKey) {
      out.push({
        severity: "warning",
        confidence: "likely",
        message: `${sdkNames} can track people across apps and websites (ads / attribution), but Info.plist has no NSUserTrackingUsageDescription. If the app tracks, Apple requires the App Tracking Transparency prompt first; Apple counts an SDK that combines your users' data with other companies' data as tracking even if you don't use it for that.`,
        evidence: limit(trackers.map((t) => t.evidence), 3),
      });
      return out;
    }
    // The app asks for tracking permission: some privacy manifest should then declare tracking.
    const manifests = ios.privacyManifests.filter((m) => m.inBuild !== false);
    const declared = manifests.some((m) => m.data.NSPrivacyTracking === true);
    const canSeeSdkManifests = trackers.every((t) => t.filesAvailable);
    const appManifest = manifests.find((m) => m.owner === "app");
    if (!declared && appManifest && canSeeSdkManifests) {
      out.push({
        severity: "warning",
        confidence: "likely",
        message: `The app asks for tracking permission and links ${sdkNames}, but no privacy manifest sets NSPrivacyTracking to true. If the app tracks, declare it (with NSPrivacyTrackingDomains) so iOS can block those domains when people say no.`,
        evidence: [{ file: appManifest.path, detail: `NSPrivacyTracking = ${String(appManifest.data.NSPrivacyTracking ?? "not set")}` }],
      });
    }
    return out;
  },
};
