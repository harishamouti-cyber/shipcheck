import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  APPLE_DATA_TYPES,
  NO_DECLARATION,
  PLAY_DATA_TYPES,
  compareDeclaration,
  parseAppPrivacy,
  parseDataSafetyCsv,
  parseInput,
  runRules,
  type DataUse,
  type ScanReport,
} from "../src/index.js";

const FIX = join(__dirname, "..", "..", "..", "fixtures");
const scan = (name: string): ScanReport => runRules(parseInput(join(FIX, name))[0]!, { now: new Date("2026-11-22T00:00:00Z") });
const byRule = (r: ScanReport, id: string) => r.findings.filter((f) => f.ruleId === id);

describe("IOS-PRIV-005 fixtures (privacy label vs. build)", () => {
  it("passes when the label covers every type the app and its SDKs' manifests list", () => {
    const r = scan("ios-declared-pass");
    expect(r.findings).toEqual([]);
    expect(r.facts.notAudited).toEqual([]);
    expect(r.dataUse?.sources.map((s) => `${s.kind}:${s.name}`)).toEqual(["app-manifest:Your app's privacy manifest", "sdk-manifest:FirebaseCrashlytics"]);
  });

  it("fails, certain, for each type an SDK manifest lists that the label leaves out", () => {
    const r = scan("ios-declared-fail");
    const f = byRule(r, "IOS-PRIV-005");
    expect(f.map((x) => `${x.severity}:${x.confidence}`)).toEqual(["blocker:certain", "blocker:certain"]);
    expect(f[0]!.message).toBe('"Crash Data" isn\'t in your App Store privacy label, but FirebaseCrashlytics lists it in its privacy manifest.');
    expect(f[1]!.message).toContain('"Other Diagnostic Data"');
    // Points at the SDK's manifest and at the declaration file.
    expect(f[0]!.evidence[0]!.file).toBe("Pods/FirebaseCrashlytics/Crashlytics/Resources/PrivacyInfo.xcprivacy");
    expect(f[0]!.evidence.at(-1)).toMatchObject({ file: ".shipcheck/app-privacy.json" });
    // Email Address is declared (fastlane JSON format), so the app's own manifest isn't flagged.
    expect(f.some((x) => x.message.includes("Email"))).toBe(false);
    expect(r.summary.verdict).toBe("RED");
  });

  it("doesn't run, and says so, when there's no declaration to compare", () => {
    const r = scan("android-pass");
    expect(byRule(r, "AND-DS-001")).toEqual([]);
    expect(r.facts.notAudited).toContain(NO_DECLARATION.google_play);
  });
});

describe("AND-DS-001 fixtures (Data safety form vs. build)", () => {
  it("passes when the exported form covers every SDK and permission", () => {
    const r = scan("android-declared-pass");
    expect(byRule(r, "AND-DS-001")).toEqual([]);
    expect(r.summary.verdict).toBe("GREEN");
  });

  it("fails for SDK data the form leaves out; verified vendor docs make it a likely blocker", () => {
    const r = scan("android-declared-fail");
    const f = byRule(r, "AND-DS-001");
    expect(f.map((x) => x.message.match(/^"([^"]+)"/)![1])).toEqual([
      "App activity: App interactions",
      "App info and performance: Diagnostics",
      "Device or other IDs",
      "Financial info: Purchase history",
      "Location: Approximate location",
    ]);
    expect(f.every((x) => x.severity === "blocker" && x.confidence === "likely")).toBe(true);
    expect(f[2]!.message).toContain("Firebase Crashlytics and Firebase Analytics collect it by default");
    expect(f[2]!.evidence[0]).toMatchObject({ file: "app/build.gradle.kts" });
    // Precise location (from the permission) and crash logs are declared.
    expect(f.some((x) => /Precise location|Crash logs/.test(x.message))).toBe(false);
  });
});

describe("comparison", () => {
  const use: DataUse = {
    store: "google_play",
    sources: [
      { kind: "permission", name: "READ_CONTACTS", dataTypes: ["PSL_CONTACTS"], evidence: { file: "AndroidManifest.xml", line: 3 } },
      { kind: "sdk", name: "Some SDK", dataTypes: ["PSL_PHOTOS"], evidence: {} },
    ],
  };

  it("a permission alone is a warning: the data may never leave the device", () => {
    const [m] = compareDeclaration(use, { source: "csv", collectsData: true, dataTypes: ["PSL_PHOTOS"] });
    expect(m).toMatchObject({ dataType: "PSL_CONTACTS", severity: "warning", confidence: "likely" });
  });

  it("an unverified SDK entry is a warning; photos or videos covers a vague source", () => {
    const ms = compareDeclaration(use, { source: "csv", collectsData: true, dataTypes: ["PSL_VIDEOS", "PSL_CONTACTS"] });
    expect(ms).toEqual([]);
    const [m] = compareDeclaration(use, { source: "csv", collectsData: true, dataTypes: ["PSL_CONTACTS"] });
    expect(m).toMatchObject({ dataType: "PSL_PHOTOS", severity: "warning" });
  });

  it("'no data collected' flags everything the build handles", () => {
    const ms = compareDeclaration(use, { source: "csv", collectsData: false, dataTypes: [] });
    expect(ms.map((m) => m.dataType).sort()).toEqual(["PSL_CONTACTS", "PSL_PHOTOS"]);
  });
});

describe("Play Console Data safety CSV", () => {
  const header = "Question ID (machine readable),Response ID (machine readable),Response value,Answer requirement,Human-friendly question label";

  it("reads the fixture export: data types, collected vs shared", () => {
    const text = readFileSync(join(FIX, "android-declared-pass/.shipcheck/data-safety.csv"), "utf8");
    const r = parseDataSafetyCsv(text, "data-safety.csv");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.declaration.collectsData).toBe(true);
    expect(r.declaration.dataTypes.sort()).toEqual(
      ["PSL_APPROX_LOCATION", "PSL_CRASH_LOGS", "PSL_DEVICE_ID", "PSL_PERFORMANCE_DIAGNOSTICS", "PSL_PRECISE_LOCATION", "PSL_PURCHASE_HISTORY", "PSL_USER_INTERACTION"].sort(),
    );
    expect(r.declaration.shared).toEqual([]);
    expect(r.warnings).toEqual([]);
  });

  it("handles a BOM, CRLF, lowercase true, ' / ' labels and shared data", () => {
    const text =
      "﻿" +
      [
        header,
        "PSL_DATA_COLLECTION_COLLECTS_PERSONAL_DATA,,true,REQUIRED,Does your app collect or share any of the required user data types?",
        'PSL_DATA_TYPES_IDENTIFIERS,PSL_DEVICE_ID,true,MULTIPLE_CHOICE,"Device or other IDs / Device or other IDs"',
        "PSL_DATA_TYPES_LOCATION,PSL_PRECISE_LOCATION,,MULTIPLE_CHOICE,Location / Precise location",
        "PSL_DATA_USAGE_RESPONSES:PSL_DEVICE_ID:PSL_DATA_USAGE_COLLECTION_AND_SHARING,PSL_DATA_USAGE_ONLY_COLLECTED,TRUE,MULTIPLE_CHOICE,Collected",
        "PSL_DATA_USAGE_RESPONSES:PSL_DEVICE_ID:PSL_DATA_USAGE_COLLECTION_AND_SHARING,PSL_DATA_USAGE_ONLY_SHARED,TRUE,MULTIPLE_CHOICE,Shared",
      ].join("\r\n");
    const r = parseDataSafetyCsv(text);
    expect(r.ok && r.declaration).toEqual({ source: "csv", collectsData: true, dataTypes: ["PSL_DEVICE_ID"], shared: ["PSL_DEVICE_ID"], file: undefined });
  });

  it("'no data collected'", () => {
    const r = parseDataSafetyCsv([header, "PSL_DATA_COLLECTION_COLLECTS_PERSONAL_DATA,,FALSE,REQUIRED,x", "PSL_DATA_TYPES_PERSONAL,PSL_NAME,,MULTIPLE_CHOICE,x"].join("\n"));
    expect(r.ok && r.declaration).toMatchObject({ collectsData: false, dataTypes: [] });
  });

  it("explains files that aren't a Data safety export", () => {
    const wrong = parseDataSafetyCsv("name,email\nAda,ada@example.com");
    expect(!wrong.ok && wrong.error).toMatch(/Export to CSV/);
    const empty = parseDataSafetyCsv(header + "\n");
    expect(!empty.ok && empty.error).toMatch(/no Data safety answers/);
    const broken = parseDataSafetyCsv(header + '\nPSL_X,"unclosed');
    expect(!broken.ok && broken.error).toMatch(/unclosed quote/);
  });

  it("warns about contradictions and keeps unknown new types", () => {
    const r = parseDataSafetyCsv([header, "PSL_DATA_COLLECTION_COLLECTS_PERSONAL_DATA,,FALSE,REQUIRED,x", "PSL_DATA_TYPES_NEW,PSL_BRAND_NEW,TRUE,MULTIPLE_CHOICE,x"].join("\n"));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.declaration.dataTypes).toEqual(["PSL_BRAND_NEW"]);
    expect(r.warnings.join(" ")).toMatch(/collects no data but also ticks/);
    expect(r.warnings.join(" ")).toMatch(/PSL_BRAND_NEW/);
  });

  it("knows all 38 Play data types", () => {
    expect(PLAY_DATA_TYPES).toHaveLength(38);
    expect(new Set(PLAY_DATA_TYPES.map((t) => t.key)).size).toBe(38);
  });
});

describe("App Store privacy label (written down as JSON)", () => {
  it("accepts App Store Connect names, manifest constants and keys", () => {
    const r = parseAppPrivacy({ dataTypes: ["Device ID", "NSPrivacyCollectedDataTypePhotosorVideos", "CrashData"] });
    expect(r.ok && r.declaration).toMatchObject({ collectsData: true, dataTypes: ["DeviceID", "PhotosOrVideos", "CrashData"] });
  });

  it("accepts fastlane's download_app_privacy_details_from_app_store output", () => {
    const r = parseAppPrivacy(JSON.stringify([{ category: "PAYMENT_INFORMATION", data_protections: ["DATA_LINKED_TO_YOU"] }, { category: "PRECISE_LOCATION" }]));
    expect(r.ok && r.declaration.dataTypes).toEqual(["PaymentInfo", "PreciseLocation"]);
    const none = parseAppPrivacy([{ data_protections: ["DATA_NOT_COLLECTED"] }]);
    expect(none.ok && none.declaration).toMatchObject({ collectsData: false, dataTypes: [] });
  });

  it("rejects unknown types and bad JSON in plain English", () => {
    const r = parseAppPrivacy({ dataTypes: ["Shoe Size"] });
    expect(!r.ok && r.error).toMatch(/Unknown App Store data types: Shoe Size/);
    const bad = parseAppPrivacy("{nope");
    expect(!bad.ok && bad.error).toMatch(/isn't valid JSON/);
  });

  it("knows all 35 App Store data types", () => {
    expect(APPLE_DATA_TYPES).toHaveLength(35);
  });
});
