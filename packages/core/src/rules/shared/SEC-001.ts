import type { Rule } from "../../types.js";
import { limit, names, VERIFIED_P11 } from "../helpers.js";

/** Anyone can unzip an app and read its strings, so a private key inside it is public. */
export const SEC_001: Rule = {
  id: "SEC-001",
  platform: "all",
  distribution: "any",
  title: "Secret key inside the app",
  guideline: "Apple 1.6 Data Security / Play: User Data",
  severity: "warning",
  confidence: "likely",
  fix: "Treat the key as leaked: revoke it and make a new one. Keep the new key on a server you control and have the app call that server (for AI and payment APIs too). Only publishable keys belong in an app.",
  sourceUrl: "https://developer.apple.com/app-store/review/guidelines/#data-security",
  lastVerified: VERIFIED_P11,
  check(facts) {
    const found = facts.signals?.secrets ?? [];
    if (!found.length) return [];
    return [{
      severity: "warning",
      confidence: "likely",
      message: `The app contains what looks like a ${names(found.map((s) => s.name))}. Anyone who downloads the app can extract it and use it at your cost, or read your users' data.`,
      evidence: limit(found.map((s) => s.evidence)),
    }];
  },
};
