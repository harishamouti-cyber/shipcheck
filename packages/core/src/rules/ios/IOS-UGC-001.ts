import type { Rule } from "../../types.js";
import { GUIDELINES_URL, VERIFIED_P10 } from "../helpers.js";
import { ugcFindings } from "../ugc.js";

export const IOS_UGC_001: Rule = {
  id: "IOS-UGC-001",
  platform: "apple",
  title: "User-generated content without report and block tools",
  guideline: "Apple 1.2",
  severity: "warning",
  confidence: "likely",
  fix: "Add a \"Report\" action on every post, comment, message and profile, a \"Block user\" action, a filter for objectionable content, and published contact details. Act on reports quickly.",
  sourceUrl: GUIDELINES_URL,
  lastVerified: VERIFIED_P10,
  check: (facts) => ugcFindings(facts, "Apple"),
};
