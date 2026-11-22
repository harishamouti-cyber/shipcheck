import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { parseInput, runRules, type ScanReport } from "../src/index.js";

const FIX = join(__dirname, "..", "..", "..", "fixtures");
const NOW = new Date("2026-11-22T00:00:00Z");

function scan(name: string, platform?: "ios" | "android"): ScanReport[] {
  return parseInput(join(FIX, name), { platform }).map((f) => runRules(f, { now: NOW }));
}
const ids = (r: ScanReport) => r.findings.map((f) => `${f.ruleId}:${f.severity}`);
const byRule = (r: ScanReport, id: string) => r.findings.filter((f) => f.ruleId === id);

describe("iOS project fixtures", () => {
  it("passing app has no blockers or warnings", () => {
    const [r] = scan("ios-pass");
    expect(r!.facts.bundleId).toBe("com.example.demo");
    expect(r!.facts.version).toBe("1.2.0");
    expect(r!.findings).toEqual([]);
    expect(r!.summary.verdict).toBe("GREEN");
    expect(r!.summary.score).toBe(100);
  });

  it("failing app trips every iOS rule", () => {
    const [r] = scan("ios-fail");
    const got = ids(r!);
    expect(got).toContain("IOS-PERM-001:blocker"); // camera used, no key
    expect(got).toContain("IOS-PERM-002:warning"); // TODO / vague strings
    expect(got).toContain("IOS-PRIV-001:blocker"); // no manifest + required-reason API
    expect(got).toContain("IOS-PRIV-002:blocker"); // UserDefaults / SystemBootTime undeclared
    expect(got).toContain("IOS-PRIV-003:blocker"); // SDWebImage without manifest
    expect(got).toContain("IOS-EXP-001:info");
    expect(got).toContain("IOS-META-001:warning");
    expect(r!.summary.verdict).toBe("RED");
  });

  it("points to the exact source line and ignores comments", () => {
    const [r] = scan("ios-fail");
    const cam = byRule(r!, "IOS-PERM-001").find((f) => f.message.includes("Camera"))!;
    expect(cam.confidence).toBe("certain");
    expect(cam.evidence[0]).toMatchObject({ file: "Demo/Scanner.swift", line: 9 });
    // location key exists (vague) → not a PERM-001 finding, but a PERM-002 one
    expect(byRule(r!, "IOS-PERM-001").some((f) => f.message.includes("Location"))).toBe(false);
    expect(byRule(r!, "IOS-PERM-002").some((f) => f.message.includes("NSLocationWhenInUseUsageDescription"))).toBe(true);
  });

  it("flags each undeclared required-reason category separately", () => {
    const [r] = scan("ios-fail");
    const msgs = byRule(r!, "IOS-PRIV-002").map((f) => f.message).join("\n");
    expect(msgs).toContain("NSPrivacyAccessedAPICategoryUserDefaults");
    expect(msgs).toContain("NSPrivacyAccessedAPICategorySystemBootTime");
    expect(msgs).not.toContain("DiskSpace");
  });

  it("listing checks catch other platforms, length limits and bad URLs", () => {
    const [r] = scan("ios-fail");
    const msgs = byRule(r!, "IOS-META-001").map((f) => f.message).join("\n");
    expect(msgs).toMatch(/mentions "Android"/);
    expect(msgs).toMatch(/keywords is \d+ characters/);
    expect(msgs).toMatch(/support_url isn't a valid public URL/);
  });

  it("reads Info.plist keys that Xcode generates from build settings", () => {
    const [r] = scan("ios-generated");
    expect(r!.facts.bundleId).toBe("com.example.gen");
    expect(byRule(r!, "IOS-PERM-001")).toEqual([]);
    expect(byRule(r!, "IOS-EXP-001")).toEqual([]);
    expect(byRule(r!, "IOS-PRIV-001")).toEqual([]); // synchronized group → manifest is in the build
  });
});

describe("evidence line numbers (for inline PR annotations)", () => {
  it("points purpose-string findings at the Info.plist line", () => {
    const [r] = scan("ios-fail");
    const todo = byRule(r!, "IOS-PERM-002").find((f) => f.message.includes("NSMicrophoneUsageDescription"))!;
    expect(todo.evidence[0]).toMatchObject({ file: "Demo/Info.plist", line: 7 });
  });

  it("points SDK findings at the lockfile line", () => {
    const [r] = scan("ios-fail");
    expect(byRule(r!, "IOS-PRIV-003")[0]!.evidence[0]).toMatchObject({ file: "Podfile.lock", line: 2 });
  });

  it("points Android permission and service findings at the manifest line", () => {
    const [r] = scan("android-fail");
    expect(byRule(r!, "AND-PERM-001")[0]!.evidence[0]).toMatchObject({ file: "app/src/main/AndroidManifest.xml", line: 4 });
    const fgs = byRule(r!, "AND-FGS-001").find((f) => f.message.includes("PlayerService"))!;
    expect(fgs.evidence[0]).toMatchObject({ file: "app/src/main/AndroidManifest.xml", line: 7 });
  });

  it("flags a vague purpose string in a Flutter app and resolves its bundle id", () => {
    const [ios] = scan("flutter-app");
    expect(ios!.facts.bundleId).toBe("com.example.plantid");
    const vague = byRule(ios!, "IOS-PERM-002").find((f) => f.message.includes("NSContactsUsageDescription"))!;
    expect(vague.evidence[0]).toMatchObject({ file: "ios/Runner/Info.plist", line: 5 });
  });
});

describe("multi-target Xcode project", () => {
  it("resolves the bundle id from an xcconfig variable", () => {
    const [r] = scan("ios-multitarget");
    expect(r!.facts.bundleId).toBe("com.acme.Multi");
    expect(r!.facts.version).toBe("3.4.1");
  });

  it("does not count an extension's purpose strings for the main app", () => {
    const [r] = scan("ios-multitarget");
    const perm = byRule(r!, "IOS-PERM-001");
    expect(perm).toHaveLength(1);
    expect(perm[0]!.message).toContain("Camera");
  });

  it("add-only photo access needs only the add key", () => {
    const [r] = scan("ios-multitarget");
    expect(byRule(r!, "IOS-PERM-001").some((f) => f.message.includes("Photo"))).toBe(false);
  });
});

describe("Android project fixtures", () => {
  it("passing app is clean", () => {
    const [r] = scan("android-pass");
    expect(r!.facts.bundleId).toBe("com.example.run");
    expect(r!.findings).toEqual([]);
    expect(r!.summary.verdict).toBe("GREEN");
  });

  it("failing app trips SDK, FGS, permission and billing rules", () => {
    const [r] = scan("android-fail");
    const got = ids(r!);
    expect(got).toContain("AND-SDK-001:blocker");
    expect(got).toContain("AND-FGS-001:blocker");
    expect(got).toContain("AND-PERM-001:warning");
    expect(got).toContain("AND-BILL-001:blocker");
  });

  it("resolves targetSdk and billing through the version catalog", () => {
    const [r] = scan("android-fail");
    expect(byRule(r!, "AND-SDK-001")[0]!.message).toContain("targetSdk is 34");
    expect(byRule(r!, "AND-BILL-001")[0]!.message).toContain("7.1.1");
  });

  it("FGS: missing type permission and missing type on a service that calls startForeground", () => {
    const [r] = scan("android-fail");
    const msgs = byRule(r!, "AND-FGS-001").map((f) => f.message).join("\n");
    expect(msgs).toContain("FOREGROUND_SERVICE_MEDIA_PLAYBACK");
    expect(msgs).toContain(".SyncService calls startForeground()");
  });
});

describe("multi-module Android project", () => {
  it("finds every app module, ignores `apply false`, and labels the Wear app", () => {
    const reports = scan("android-modules");
    expect(reports.map((r) => [r.facts.module, r.facts.formFactor])).toEqual([["app", "phone"], ["wear", "wear"]]);
    expect(reports[0]!.facts.bundleId).toBe("com.example.pod"); // from namespace
  });

  it("reads targetSdk from an applied script and points evidence at that file", () => {
    const [app] = scan("android-modules");
    const f = byRule(app!, "AND-SDK-001")[0]!;
    expect(f.message).toContain("targetSdk is 34");
    expect(f.evidence[0]).toMatchObject({ file: "common.gradle", line: 4 });
  });

  it("merges local library modules: their services and dependencies are checked", () => {
    const [app, wear] = scan("android-modules");
    const fgs = byRule(app!, "AND-FGS-001")[0]!;
    expect(fgs.message).toContain("FOREGROUND_SERVICE_MEDIA_PLAYBACK");
    expect(fgs.evidence[0]!.file).toBe("playback/src/main/AndroidManifest.xml");
    expect(byRule(app!, "AND-BILL-001")[0]!.evidence[0]!.file).toBe("playback/build.gradle");
    // Wear OS requires 35 → the wear module at 35 passes
    expect(byRule(wear!, "AND-SDK-001")).toEqual([]);
  });
});

describe("cross-platform projects", () => {
  it("scans both ios/ and android/ of a Flutter app", () => {
    const reports = scan("flutter-app");
    expect(reports.map((r) => r.facts.platform)).toEqual(["ios", "android"]);
    const ios = reports[0]!;
    expect(ios.facts.framework).toBe("flutter");
    // image_picker implies camera; no NSCameraUsageDescription → warning (likely), not blocker
    const cam = byRule(ios, "IOS-PERM-001")[0]!;
    expect(cam.severity).toBe("warning");
    expect(cam.confidence).toBe("likely");
    // path_provider is on Apple's list but files aren't present → info only
    expect(byRule(ios, "IOS-PRIV-003")[0]!.severity).toBe("info");
    // flutter.targetSdkVersion can't be resolved → not guessed, listed as not audited
    const android = reports[1]!;
    expect(byRule(android, "AND-SDK-001")).toEqual([]);
    expect(android.facts.notAudited.join(" ")).toContain("flutter.targetSdkVersion");
  });

  it("--platform limits to one side", () => {
    expect(scan("flutter-app", "android").map((r) => r.facts.platform)).toEqual(["android"]);
  });
});
