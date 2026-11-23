import type { Rule } from "../../types.js";
import { VERIFIED_P8, limit, names } from "../helpers.js";

export const IOS_LOGIN_001: Rule = {
  id: "IOS-LOGIN-001",
  platform: "apple",
  title: "Social login without an equivalent privacy-focused login",
  guideline: "Apple 4.8 Login Services",
  severity: "warning",
  confidence: "likely",
  fix: "Offer Sign in with Apple (or another login that only collects name and email, lets people hide their email, and doesn't track for ads without consent) next to the social login buttons. Not needed if the app only uses your own accounts, is an education/enterprise app using existing org accounts, uses a government ID, or is a client for that third-party service.",
  sourceUrl: "https://developer.apple.com/app-store/review/guidelines/#login-services",
  lastVerified: VERIFIED_P8,
  check(facts) {
    const s = facts.signals;
    if (!s || !s.thirdPartyLogin.length || s.privacyLogin.length) return [];
    return [{
      severity: "warning",
      confidence: "likely",
      message: `${names(s.thirdPartyLogin.map((l) => l.name))} is used for sign-in, but no Sign in with Apple was found. If it sets up the user's main account, Apple requires an equivalent login option that limits data to name and email, lets people keep their email private, and doesn't collect interactions for advertising without consent.`,
      evidence: limit(s.thirdPartyLogin.map((l) => l.evidence), 3),
    }];
  },
};
