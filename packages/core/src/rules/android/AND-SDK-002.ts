import type { Rule } from "../../types.js";
import { VERIFIED, ev } from "../helpers.js";

export const AND_SDK_002: Rule = {
  id: "AND-SDK-002",
  platform: "android",
  title: "Next target API deadline is within 90 days",
  guideline: "Play: Target API level requirements",
  severity: "info",
  confidence: "certain",
  fix: "Plan the targetSdk upgrade now so the next release isn't blocked.",
  sourceUrl: "https://developer.android.com/google/play/requirements/target-sdk",
  lastVerified: VERIFIED,
  check(facts, { policy, now }) {
    const a = facts.android;
    const next = policy.android.nextTargetSdk;
    if (!a || a.targetSdk === undefined || !next) return [];
    const date = new Date(next.effectiveDate);
    const days = Math.ceil((date.getTime() - now.getTime()) / 86_400_000);
    if (days < 0 || days > 90) return [];
    const required = next[a.formFactor];
    if (a.targetSdk >= required) return [];
    return [{ severity: "info", confidence: "certain", message: `In ${days} days (${next.effectiveDate}) Play will require targetSdk ${required}; this app targets ${a.targetSdk}.`, evidence: ev(a.targetSdkSource) }];
  },
};
