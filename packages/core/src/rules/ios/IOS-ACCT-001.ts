import type { Rule } from "../../types.js";
import { VERIFIED_P8, limit, names } from "../helpers.js";

export const IOS_ACCT_001: Rule = {
  id: "IOS-ACCT-001",
  platform: "apple",
  title: "Account creation without in-app account deletion",
  guideline: "Apple 5.1.1(v)",
  severity: "warning",
  confidence: "likely",
  fix: "Add a clear \"Delete account\" option in the app (usually in Settings or Profile) that deletes the account and its personal data, not just deactivates it. You may link straight to a web page that finishes the deletion. If people sign in with Apple, also revoke their tokens with the Sign in with Apple REST API.",
  sourceUrl: "https://developer.apple.com/support/offering-account-deletion-in-your-app/",
  lastVerified: VERIFIED_P8,
  check(facts) {
    const s = facts.signals;
    if (!s?.codeScanned) return [];
    const creation = [...s.accountCreation, ...s.thirdPartyLogin, ...s.privacyLogin];
    if (!creation.length || s.accountDeletion.length) return [];
    const siwa = s.privacyLogin.length > 0;
    return [{
      severity: "warning",
      confidence: "likely",
      message: `The app appears to let people create an account (${names(creation.map((c) => c.name))}), but no in-app account deletion was found in ${names(s.searched)}. Apps that support account creation must let people start deleting their account inside the app.${siwa ? " With Sign in with Apple, deletion should also revoke the user's Apple tokens." : ""}`,
      evidence: limit(creation.map((c) => c.evidence), 3),
    }];
  },
};
