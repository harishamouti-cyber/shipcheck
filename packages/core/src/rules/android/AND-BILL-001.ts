import type { Rule } from "../../types.js";
import { VERIFIED, majorOf, ev } from "../helpers.js";

export const AND_BILL_001: Rule = {
  id: "AND-BILL-001",
  platform: "android",
  title: "Google Play Billing Library is too old",
  guideline: "Play: Billing Library deprecation",
  storeCodes: ["Play Console: Billing Library version"],
  severity: "blocker",
  confidence: "certain",
  fix: "Upgrade com.android.billingclient:billing(-ktx) to the required major version and migrate removed APIs (see Google's migration guide). If you use RevenueCat or another wrapper, upgrade that SDK instead.",
  sourceUrl: "https://developer.android.com/google/play/billing/deprecation-faq",
  lastVerified: VERIFIED,
  check(facts, { policy, now }) {
    const a = facts.android;
    if (!a?.playBillingVersion) return [];
    const req = policy.android.billing;
    if (now < new Date(req.effectiveDate)) return [];
    const major = majorOf(a.playBillingVersion);
    if (!Number.isFinite(major) || major >= req.minMajor) return [];
    return [{
      severity: "blocker",
      confidence: "certain",
      message: `Play Billing Library ${a.playBillingVersion} is used. Since ${req.effectiveDate}, new apps and updates must use version ${req.minMajor} or later.`,
      evidence: ev(a.playBillingEvidence),
    }];
  },
};
