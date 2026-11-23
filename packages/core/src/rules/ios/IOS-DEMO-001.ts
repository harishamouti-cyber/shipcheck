import type { Rule } from "../../types.js";
import { GUIDELINES_URL, VERIFIED_P10, limit, names } from "../helpers.js";

export const IOS_DEMO_001: Rule = {
  id: "IOS-DEMO-001",
  platform: "apple",
  title: "App has a sign-in, but no demo account for App Review",
  guideline: "Apple 2.1",
  severity: "warning",
  confidence: "likely",
  fix: "Give App Review a working demo account (or a full demo mode): App Store Connect > your version > App Review Information > Sign-in required, or fastlane/metadata/review_information/demo_user.txt and demo_password.txt. Keep the backend for that account running during review.",
  sourceUrl: GUIDELINES_URL,
  lastVerified: VERIFIED_P10,
  check(facts) {
    const s = facts.signals;
    const ri = facts.reviewInfo;
    // Only when the project keeps its App Review details in fastlane: otherwise they live in App Store Connect, which we can't see.
    if (!s?.codeScanned || !ri) return [];
    const login = [...(s.signIn ?? []), ...s.accountCreation, ...s.thirdPartyLogin, ...s.privacyLogin];
    if (!login.length || (ri.demoUser && ri.demoPassword)) return [];
    if (ri.notes && /\b(demo|test) (account|user|mode|login)|\bno (login|sign[- ]?in|account) (is )?(needed|required)\b/i.test(ri.notes)) return [];
    return [{
      severity: "warning",
      confidence: "likely",
      message: `The app has a sign-in (${names(login.map((l) => l.name))}), but ${ri.file} has no demo account (demo_user.txt / demo_password.txt) and the review notes don't describe one. Missing demo access is one of the most common 2.1 rejections.`,
      evidence: [{ file: ri.file, detail: "no demo_user.txt / demo_password.txt" }, ...limit(login.map((l) => l.evidence), 2)],
    }];
  },
};
