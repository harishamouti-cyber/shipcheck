import type { Rule } from "../../types.js";
import { VERIFIED, ev } from "../helpers.js";

export const AND_SDK_001: Rule = {
  id: "AND-SDK-001",
  platform: "android",
  title: "targetSdkVersion below Google Play's requirement",
  guideline: "Play: Target API level requirements",
  storeCodes: ["Play Console: target API level"],
  severity: "blocker",
  confidence: "certain",
  fix: "Raise targetSdk in the app module's build.gradle to the required level, then test the behaviour changes for each Android version you skip.",
  sourceUrl: "https://developer.android.com/google/play/requirements/target-sdk",
  lastVerified: VERIFIED,
  check(facts, { policy, now }) {
    const a = facts.android;
    if (!a || a.targetSdk === undefined) return [];
    const req = policy.android.targetSdk;
    if (now < new Date(req.effectiveDate)) return [];
    const required = req[a.formFactor];
    if (a.targetSdk >= required) return [];
    const label = { phone: "phone/tablet", wear: "Wear OS", auto: "Android Automotive", tv: "Android TV", xr: "Android XR" }[a.formFactor];
    return [{
      severity: "blocker",
      confidence: "certain",
      message: `targetSdk is ${a.targetSdk}. Since ${req.effectiveDate}, new apps and updates for ${label} must target API ${required} or higher. Play Console will block the upload.`,
      evidence: ev(a.targetSdkSource),
    }];
  },
};
