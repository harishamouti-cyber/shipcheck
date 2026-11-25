import type { Rule } from "../../types.js";
import { limit, VERIFIED_P11, type F } from "../helpers.js";

export const IOS_BUILD_001: Rule = {
  id: "IOS-BUILD-001",
  platform: "ios",
  title: "This file can't be uploaded to the App Store",
  guideline: "App Store Connect upload validation",
  storeCodes: ["ITMS-90087", "ITMS-90161", "ITMS-90046"],
  severity: "blocker",
  confidence: "certain",
  fix: "In Xcode: Product > Archive, then Distribute App > App Store Connect. For simulator code inside a framework, use the .xcframework version of the SDK, or strip the x86_64 part with lipo.",
  sourceUrl: "https://developer.apple.com/documentation/xcode/distributing-your-app-for-beta-testing-and-releases",
  lastVerified: VERIFIED_P11,
  check(facts) {
    const b = facts.ios?.build;
    if (!b) return [];
    const out: F[] = [];
    if (b.simulatorCode.length)
      out.push({ severity: "blocker", confidence: "certain", message: `${b.simulatorCode.length === 1 ? "A binary contains" : `${b.simulatorCode.length} binaries contain`} simulator code (x86_64 or i386). App Store Connect rejects it as an unsupported architecture (ITMS-90087).`, evidence: limit(b.simulatorCode) });
    // A test build is fine to scan, so this only warns: the same app exported for the store has neither.
    if (b.debuggable || b.provisionedDevices)
      out.push({
        severity: "warning",
        confidence: "certain",
        message: `This is a ${b.debuggable ? "development" : "ad hoc"} build, not an App Store export: ${b.debuggable ? "it's signed with get-task-allow (a debugger can attach)" : "its provisioning profile lists test devices"}. App Store Connect won't accept this file.`,
        evidence: [b.debuggable ?? b.provisionedDevices!],
      });
    return out;
  },
};
