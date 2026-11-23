import type { Rule } from "../../types.js";
import { BACKGROUND_MODES } from "../../knowledge/app-signals.js";
import { GUIDELINES_URL, VERIFIED_P10, type F } from "../helpers.js";


export const IOS_BG_001: Rule = {
  id: "IOS-BG-001",
  platform: "ios",
  title: "Background mode declared but not used",
  guideline: "Apple 2.5.4",
  severity: "warning",
  confidence: "likely",
  fix: "Remove the background modes the app doesn't need (Xcode > Signing & Capabilities > Background Modes, or UIBackgroundModes in Info.plist). If a feature does need one, be ready to show it to App Review, e.g. audio that keeps playing when the app is closed.",
  sourceUrl: GUIDELINES_URL,
  lastVerified: VERIFIED_P10,
  check(facts) {
    const ios = facts.ios;
    // Source projects only: a compiled binary hides what statically linked SDKs call.
    if (!ios || facts.inputKind !== "xcode-project" || !facts.signals?.codeScanned) return [];
    const modes = ios.infoPlist.UIBackgroundModes;
    if (!Array.isArray(modes)) return [];
    const deps = ios.allDependencies ?? ios.linkedSdks.map((s) => s.name);
    const used = new Set((facts.signals.backgroundUses ?? []).map((u) => u.id));
    const out: F[] = [];
    for (const mode of modes) {
      const m = typeof mode === "string" ? BACKGROUND_MODES[mode] : undefined;
      if (!m || used.has(mode as string) || deps.some((d) => m.deps.test(d))) continue;
      out.push({
        severity: "warning",
        confidence: "likely",
        message: `UIBackgroundModes includes "${mode}", but no code that would ${m.label} was found. Apple only allows background modes for their intended purpose and rejects unused ones.`,
        evidence: [{ ...(ios.infoPlistKeyEvidence?.UIBackgroundModes ?? { file: ios.infoPlistPath }), detail: `UIBackgroundModes: ${mode}` }],
      });
    }
    return out;
  },
};

