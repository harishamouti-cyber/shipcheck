import type { Rule } from "../../types.js";
import { VERIFIED_P8, limit, names } from "../helpers.js";

export const AND_AI_001: Rule = {
  id: "AND-AI-001",
  platform: "android",
  title: "Generative AI without an in-app way to report content",
  guideline: "Play: AI-Generated Content",
  severity: "warning",
  confidence: "likely",
  fix: "Add a \"Report\" or flag button on AI responses / generated images that sends the report to you without leaving the app, and use the reports to improve filtering. Not needed if AI only summarizes non-AI content or improves an existing feature (e.g. suggested email drafts).",
  sourceUrl: "https://support.google.com/googleplay/android-developer/answer/13985936",
  lastVerified: VERIFIED_P8,
  check(facts) {
    const s = facts.signals;
    if (!facts.android || !s?.codeScanned || !s.aiProviders.length || s.aiReporting.length) return [];
    return [{
      severity: "warning",
      confidence: "likely",
      message: `The app uses ${names(s.aiProviders.map((p) => p.name))}, but no way to report or flag AI-generated content was found in ${names(s.searched)}. If the app generates content (chatbots, AI images, voice or video), Google Play requires in-app reporting of offensive content without leaving the app.`,
      evidence: limit(s.aiProviders.map((p) => p.evidence), 3),
    }];
  },
};
