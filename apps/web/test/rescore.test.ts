import { describe, expect, it } from "vitest";
import type { DataUse } from "@shipcheck/core";
import { rescore, storedScore } from "../lib/store/rescore";
import type { DeclarationRow } from "../lib/store/declarations";

/** The app list and history table show the same score as the scan page (Phase 6 follow-up). */
const scan = { score: 92, verdict: "GREEN" as const, blocker_count: 0, warning_count: 0, info_count: 1 };
const use: DataUse = {
  store: "app_store",
  sources: [{ kind: "app-manifest", name: "app", dataTypes: ["EmailAddress", "DeviceID"], evidence: { file: "PrivacyInfo.xcprivacy" } }],
};
const decl = (types: string[]): DeclarationRow => ({ id: "d", store: "app_store", source: "manual", collects_data: true, data_types: types, details: null, created_at: "" });

describe("rescore", () => {
  it("adds declaration mismatches to the stored findings", () => {
    const s = rescore(scan, use, [{ severity: "info", confidence: "certain" }], decl(["EmailAddress"]));
    expect(s.verdict).toBe("RED");
    expect(s.blocker).toBe(1);
    expect(s.mismatches).toBe(1);
    expect(s.score).toBeLessThanOrEqual(59);
  });

  it("keeps the stored score when everything is declared, there is no data use, or the Mac app ships outside the store", () => {
    expect(rescore(scan, use, [], decl(["EmailAddress", "DeviceID"]))).toEqual(storedScore(scan));
    expect(rescore(scan, null, [], decl([]))).toEqual(storedScore(scan));
    expect(rescore({ ...scan, distribution: "direct" }, use, [], decl([]))).toEqual(storedScore(scan));
  });
});
