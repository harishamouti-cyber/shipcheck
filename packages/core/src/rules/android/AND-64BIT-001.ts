import type { Rule } from "../../types.js";
import { limit, VERIFIED_P11 } from "../helpers.js";

const PAIR: Record<string, string> = { "armeabi-v7a": "arm64-v8a", armeabi: "arm64-v8a", x86: "x86_64" };

export const AND_64BIT_001: Rule = {
  id: "AND-64BIT-001",
  platform: "android",
  title: "32-bit native code without its 64-bit version",
  guideline: "Play: 64-bit requirement",
  storeCodes: ["Play Console: 64-bit requirement"],
  severity: "blocker",
  confidence: "certain",
  fix: "Build native code for arm64-v8a (and x86_64 if you ship x86): add them to ndk.abiFilters, and update SDKs that only ship 32-bit .so files.",
  sourceUrl: "https://developer.android.com/google/play/requirements/64-bit",
  lastVerified: VERIFIED_P11,
  check(facts) {
    const a = facts.android;
    if (!a || a.formFactor !== "phone") return [];
    const abis = new Set(a.nativeLibs.map((l) => l.abi));
    const lonely = [...abis].filter((x) => PAIR[x] && !abis.has(PAIR[x]!));
    if (!lonely.length) return [];
    // A single APK may be one of a split set whose 64-bit part is another file; a bundle holds everything.
    const sure = facts.inputKind === "aab";
    return [{
      severity: sure ? "blocker" : "warning",
      confidence: sure ? "certain" : "likely",
      message: `Native code ships for ${lonely.join(" and ")} without ${[...new Set(lonely.map((x) => PAIR[x]))].join(" and ")}. Google Play requires a 64-bit version of every 32-bit architecture${sure ? "" : " (ignore this if you upload separate APKs per architecture)"}.`,
      evidence: limit(a.nativeLibs.filter((l) => lonely.includes(l.abi)).map((l) => ({ file: l.path, detail: l.abi }))),
    }];
  },
};
