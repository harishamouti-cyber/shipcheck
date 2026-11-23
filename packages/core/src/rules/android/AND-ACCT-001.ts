import type { Rule } from "../../types.js";
import { VERIFIED_P10, limit, names } from "../helpers.js";

export const AND_ACCT_001: Rule = {
  id: "AND-ACCT-001",
  platform: "android",
  title: "Account creation without in-app account deletion",
  guideline: "Play: User Data policy (account deletion)",
  severity: "warning",
  confidence: "likely",
  fix: "Add an in-app path to delete the account and its data, and publish a web page where people can request deletion without reinstalling the app. Enter that web link in Play Console > App content > Data safety.",
  sourceUrl: "https://support.google.com/googleplay/android-developer/answer/13327111",
  lastVerified: VERIFIED_P10,
  check(facts) {
    const s = facts.signals;
    if (!s?.codeScanned) return [];
    const creation = [...s.accountCreation, ...s.thirdPartyLogin];
    if (!creation.length || s.accountDeletion.length) return [];
    return [{
      severity: "warning",
      confidence: "likely",
      message: `The app appears to let people create an account (${names(creation.map((c) => c.name))}), but no in-app account deletion was found in ${names(s.searched)}. Google Play requires an in-app deletion path plus a web link for deletion requests.`,
      evidence: limit(creation.map((c) => c.evidence), 3),
    }];
  },
};
