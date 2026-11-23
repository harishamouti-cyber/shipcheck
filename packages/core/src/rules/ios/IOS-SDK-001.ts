import type { Rule } from "../../types.js";
import { VERIFIED_P10 } from "../helpers.js";

export const IOS_SDK_001: Rule = {
  id: "IOS-SDK-001",
  platform: "ios",
  title: "Built with an SDK older than App Store Connect accepts",
  guideline: "Apple SDK minimum requirements",
  storeCodes: ["ITMS-90725"],
  severity: "blocker",
  confidence: "certain",
  fix: "Build and archive with the current Xcode (Xcode 26 or later, iOS 26 SDK). This doesn't change which iOS versions the app supports; that's still your deployment target.",
  sourceUrl: "https://developer.apple.com/news/upcoming-requirements/?id=04282026a",
  lastVerified: VERIFIED_P10,
  check(facts, ctx) {
    const min = ctx.policy.apple;
    const plist = facts.ios?.infoPlist;
    // Only built apps record the SDK they were built with.
    if (!min || !plist || facts.inputKind !== "ipa" || ctx.now < new Date(min.minSdkEffectiveDate)) return [];
    const sdkName = typeof plist.DTSDKName === "string" ? plist.DTSDKName : undefined;
    const m = sdkName?.match(/^([a-z]+?)(\d+)(?:\.\d+)*$/);
    if (!m) return [];
    const need = min.minSdk[m[1]!];
    const have = Number(m[2]);
    if (!need || have >= need) return [];
    const xcode = typeof plist.DTXcode === "string" ? ` with Xcode ${plist.DTXcode.replace(/^0*(\d+)(\d)(\d)$/, "$1.$2")}` : "";
    return [{
      severity: "blocker",
      confidence: "certain",
      message: `This build was made with the ${sdkName} SDK${xcode}. Since ${min.minSdkEffectiveDate}, App Store Connect only accepts apps built with Xcode ${min.minXcode} or later and the ${m[1]} ${need} SDK.`,
      evidence: [{ file: facts.ios!.infoPlistPath, detail: `DTSDKName = ${sdkName}` }],
    }];
  },
};
