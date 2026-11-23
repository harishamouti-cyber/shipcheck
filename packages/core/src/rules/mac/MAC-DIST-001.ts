import type { Rule } from "../../types.js";
import { MAC_RESOURCES, SANDBOX } from "../../knowledge/mac.js";
import { macResourceUse } from "./MAC-SBX-003.js";
import { VERIFIED_P9, type F, limit, names, shortPath } from "../helpers.js";

export const MAC_DIST_001: Rule = {
  id: "MAC-DIST-001",
  platform: "macos",
  distribution: "direct",
  title: "Hardened Runtime is off (outside the store)",
  guideline: "Notarization requirements",
  severity: "blocker",
  confidence: "certain",
  fix: "In Xcode, add the Hardened Runtime capability to the app and every helper/tool target (ENABLE_HARDENED_RUNTIME = YES), or sign with `codesign --options runtime`. Then tick the Resource Access items the app uses (Camera, Audio Input, Location, Apple Events…), or those features stop working.",
  sourceUrl: "https://developer.apple.com/documentation/security/hardened-runtime",
  lastVerified: VERIFIED_P9,
  check(facts) {
    const mac = facts.macos;
    if (!mac) return [];
    const out: F[] = [];
    const off = mac.code.filter((c) => c.executable && c.signed !== false && c.hardenedRuntime === false);
    if (off.length) {
      out.push({
        severity: "blocker",
        confidence: "certain",
        message: `Hardened Runtime is off for ${names(off.map((c) => shortPath(c.path)))}. The notary service rejects executables without it ("The executable does not have the hardened runtime enabled"), and Gatekeeper then blocks the app.`,
        evidence: limit(off.map((c) => c.evidence), 5),
      });
    }
    const main = mac.code.find((c) => c.role === "main");
    if (main?.hardenedRuntime && main.entitlements?.[SANDBOX] !== true) {
      const ents = main.entitlements ?? {};
      const use = macResourceUse(facts);
      for (const r of MAC_RESOURCES) {
        if (!r.hardened || ents[r.hardened] === true) continue;
        const hits = use.get(r.id);
        if (!hits?.length) continue;
        out.push({
          severity: "warning",
          confidence: "likely",
          message: `The app uses ${r.label}, but its Hardened Runtime entitlements don't include ${r.hardened}, so macOS blocks that access.`,
          evidence: [...limit(hits.map((h) => h.evidence), 2), main.evidence],
        });
      }
    }
    return out;
  },
};
