import type { Rule } from "../../types.js";
import { GUIDELINES_URL, VERIFIED_P9, limit } from "../helpers.js";

export const MAC_CODE_001: Rule = {
  id: "MAC-CODE-001",
  platform: "macos",
  title: "Runs or loads code that isn't part of the app",
  guideline: "Apple 2.5.2 / 2.4.5(iv)",
  severity: "warning",
  confidence: "likely",
  fix: "Make sure the app only runs code that ships inside its own signed bundle. Don't download scripts, plug-ins or binaries and run them, don't make downloaded files executable, and don't use a shell to do what an API can. If you run your own bundled helper, embed it signed and sandboxed (with com.apple.security.inherit).",
  sourceUrl: GUIDELINES_URL,
  lastVerified: VERIFIED_P9,
  check(facts) {
    const hits = facts.macos?.codeExecution ?? [];
    if (!hits.length) return [];
    const what = [...new Set(hits.map((h) => h.symbol))];
    return [{
      severity: "warning",
      confidence: "likely",
      message: `The ${hits.some((h) => h.origin === "code") ? "code" : "app binary"} ${what.join("; ")}. Apps may not download, install or run code that adds or changes features. Fine if it only runs code shipped in the bundle; be ready to explain it in review notes.`,
      evidence: limit(hits.map((h) => h.evidence), 4),
    }];
  },
};
