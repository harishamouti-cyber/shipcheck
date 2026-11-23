import { describe, expect, it } from "vitest";
import type { ScanReport } from "@shipcheck/core";
import { annotations, isBuiltFile, rebaseEvidence } from "../src/github";

const report = (inputKind: ScanReport["facts"]["inputKind"]): ScanReport =>
  ({
    facts: { platform: "android", inputKind, framework: "flutter", notAudited: [], root: "x" },
    findings: [
      {
        ruleId: "AND-AI-001", severity: "warning", confidence: "likely", message: "m",
        evidence: [{ file: "base/dex/classes.dex" }],
        rule: { id: "AND-AI-001", title: "t", fix: "f" },
      },
    ],
  }) as unknown as ScanReport;

describe("built files (.ipa / .apk / .aab)", () => {
  it("treats an .aab like other built files: no inline annotations, paths not rebased", () => {
    expect(isBuiltFile(report("aab"))).toBe(true);
    expect(isBuiltFile(report("expo-config"))).toBe(false);
    expect(annotations([report("aab")])).toEqual([]);
    expect(rebaseEvidence([report("aab")], "mobile")[0]!.findings[0]!.evidence[0]!.file).toBe("base/dex/classes.dex");
    expect(rebaseEvidence([report("expo-config")], "mobile")[0]!.findings[0]!.evidence[0]!.file).toBe("mobile/base/dex/classes.dex");
  });
});
