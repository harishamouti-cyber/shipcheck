import type { Rule } from "../../types.js";
import { VERIFIED_P8, limit, names } from "../helpers.js";

export const IOS_AI_001: Rule = {
  id: "IOS-AI-001",
  platform: "apple",
  title: "Data sent to a third-party AI without a consent screen",
  guideline: "Apple 5.1.2(i)",
  severity: "warning",
  confidence: "likely",
  fix: "Before the first request, show a screen that names the AI provider, says what is sent (text, photos, voice…), and asks people to agree; remember their answer and let them change it. Mention the provider in your privacy policy and privacy label. Calling the provider from your own server also keeps the API key out of the app.",
  sourceUrl: "https://developer.apple.com/app-store/review/guidelines/#data-use-and-sharing",
  lastVerified: VERIFIED_P8,
  check(facts) {
    const s = facts.signals;
    if (!s?.codeScanned || !s.aiProviders.length || s.aiConsent.length) return [];
    return [{
      severity: "warning",
      confidence: "likely",
      message: `The app uses ${names(s.aiProviders.map((p) => p.name))}, but no text asking permission to share data with an AI service was found in ${names(s.searched)}. Apple requires apps to clearly say when personal data is shared with third parties, including third-party AI, and to get explicit permission first.`,
      evidence: limit(s.aiProviders.map((p) => p.evidence), 3),
    }];
  },
};
