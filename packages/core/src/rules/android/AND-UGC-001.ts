import type { Rule } from "../../types.js";
import { VERIFIED_P10 } from "../helpers.js";
import { ugcFindings } from "../ugc.js";

export const AND_UGC_001: Rule = {
  id: "AND-UGC-001",
  platform: "android",
  title: "User-generated content without report and block tools",
  guideline: "Play: User Generated Content policy",
  severity: "warning",
  confidence: "likely",
  fix: "Publish terms of use, add an in-app way to report objectionable content and a way to block other users, and moderate what's posted.",
  sourceUrl: "https://support.google.com/googleplay/android-developer/answer/9876937",
  lastVerified: VERIFIED_P10,
  check: (facts) => ugcFindings(facts, "Google Play"),
};
