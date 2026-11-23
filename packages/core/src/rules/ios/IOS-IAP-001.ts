import type { Rule } from "../../types.js";
import { GUIDELINES_URL, VERIFIED_P10, limit, names } from "../helpers.js";

export const IOS_IAP_001: Rule = {
  id: "IOS-IAP-001",
  platform: "apple",
  title: "In-app purchases without a way to restore them",
  guideline: "Apple 3.1.1",
  severity: "warning",
  confidence: "likely",
  fix: "Add a visible \"Restore Purchases\" button (usually on the paywall and in Settings) that calls AppStore.sync() (StoreKit 2), restoreCompletedTransactions() (StoreKit 1) or Purchases.shared.restorePurchases() (RevenueCat). Not needed if you only sell consumables.",
  sourceUrl: GUIDELINES_URL,
  lastVerified: VERIFIED_P10,
  check(facts) {
    const s = facts.signals;
    if (!s?.codeScanned || !s.purchases?.length || s.restorePurchases?.length) return [];
    // A dependency alone may be unused; ask for code or binary evidence of a purchase.
    const real = s.purchases.filter((p) => p.via !== "dependency");
    if (!real.length) return [];
    const subs = s.subscriptions ?? [];
    return [{
      severity: subs.length ? "warning" : "info",
      confidence: "likely",
      message: `The app sells in-app purchases (${names(real.map((p) => p.name))})${subs.length ? ", including subscriptions," : ""} but no restore option was found. Apple requires a restore mechanism for restorable purchases (subscriptions and non-consumables)${subs.length ? "" : "; ignore this if you only sell consumables"}.`,
      evidence: limit([...real, ...subs].map((p) => p.evidence), 3),
    }];
  },
};
