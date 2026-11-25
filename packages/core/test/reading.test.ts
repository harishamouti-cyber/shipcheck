import { describe, expect, it } from "vitest";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { looksDirect } from "../src/parsers/mac-project.js";
import { parseInput, runRules } from "../src/index.js";

/** A scan must read the right target, and must never look clean when it couldn't read the essentials. */
const FIX = join(__dirname, "..", "..", "..", "fixtures");
const NOW = new Date("2026-11-25T00:00:00Z");
const scan = (dir: string) => parseInput(dir).map((f) => ({ f, r: runRules(f, { now: NOW }) }));

describe("projects whose settings live only in included .xcconfig files (NetNewsWire style)", () => {
  const reports = scan(join(FIX, "apple-xcconfig"));
  it("finds both app targets, never the test target, with the right ids, versions and Info.plist", () => {
    expect(reports.map((x) => [x.f.platform, x.f.bundleId, x.f.version, x.f.ios!.infoPlistPath])).toEqual([
      ["ios", "com.example.reader.ios", "6.1", "iOS/Info.plist"],
      ["macos", "com.example.reader.mac", "6.1", "Mac/Info.plist"],
    ]);
  });
  it("checks each platform's own code only", () => {
    const [ios, mac] = reports;
    const perm = (x: typeof ios) => x!.r.findings.filter((f) => f.ruleId === "IOS-PERM-001").map((f) => f.message).join();
    expect(perm(ios)).toMatch(/Camera/); // iOS/Scanner.swift, no purpose string: a real blocker
    expect(perm(mac)).toBe(""); // the Mac app doesn't contain that file
    expect(perm(ios)).not.toMatch(/Contacts/); // only test code uses contacts
    expect(mac!.f.macos!.sandboxEnabled).toBe(true);
    expect(mac!.f.macos!.hardenedRuntime).toBe(true);
    expect(mac!.r.findings.some((f) => f.ruleId.startsWith("MAC-SBX"))).toBe(false);
    for (const x of reports) expect(x.r.findings.some((f) => f.ruleId === "IOS-PRIV-006")).toBe(false); // Shared/ stays in scope
  });
});

it("says when a Mac app checked against store rules looks like a direct download", () => {
  const base = { distributionSource: "default", sandboxEnabled: true, hardenedRuntime: true, autoUpdaters: [], installOutsideContainer: [] };
  const m = (o: object) => looksDirect({ ...base, ...o } as never) ?? "";
  expect(m({})).toBe("");
  expect(m({ sandboxEnabled: false })).toMatch(/no App Sandbox, Hardened Runtime/);
  expect(m({ autoUpdaters: [{ name: "Sparkle" }] })).toMatch(/\(Sparkle, /); // sandboxed, but ships its own updater
  expect(m({ sandboxEnabled: false, distributionSource: "flag" })).toBe("");
});

describe("SCAN-001: never a clean pass when something essential couldn't be read", () => {
  const without = (fixture: string, ...paths: string[]) => {
    const dir = mkdtempSync(join(tmpdir(), "okayed-read-"));
    cpSync(join(FIX, fixture), dir, { recursive: true });
    for (const p of paths) rmSync(join(dir, p), { recursive: true, force: true });
    const out = scan(dir)[0]!;
    rmSync(dir, { recursive: true, force: true });
    return out.r;
  };
  it("warns, caps the score and drops the GREEN verdict", () => {
    const r = without("ios-pass", "Demo/Info.plist");
    const f = r.findings.find((x) => x.ruleId === "SCAN-001")!;
    expect(f).toMatchObject({ severity: "warning", confidence: "certain" });
    expect(f.message).toMatch(/Info\.plist/);
    expect(r.summary.verdict).not.toBe("GREEN");
    expect(r.summary.score).toBeLessThan(90);
  });
  it("reports missing source code", () => {
    const r = without("ios-pass", "Demo/ReceiptScanner.swift", "Demo/LegalLinks.swift");
    expect(r.findings.find((x) => x.ruleId === "SCAN-001")?.message).toMatch(/source code/);
  });
  it("reads Flutter's default targetSdk from the installed SDK, and only mentions it when it can't", () => {
    const dir = mkdtempSync(join(tmpdir(), "okayed-flutter-"));
    cpSync(join(FIX, "flutter-app"), dir, { recursive: true });
    mkdirSync(join(dir, "lib"));
    writeFileSync(join(dir, "lib", "main.dart"), "void main() {}\n");
    const android = () => scan(dir).find((x) => x.f.platform === "android")!;
    expect(android().r.findings.filter((f) => f.ruleId === "SCAN-001").map((f) => f.severity)).toEqual(["info"]);
    const sdk = join(dir, "sdk");
    const kt = join(sdk, "packages/flutter_tools/gradle/src/main/kotlin");
    mkdirSync(kt, { recursive: true });
    writeFileSync(join(kt, "FlutterExtension.kt"), "open class FlutterExtension {\n    val targetSdkVersion: Int = 34\n}\n");
    writeFileSync(join(dir, "android", "local.properties"), `flutter.sdk=${sdk}\n`);
    const a = android();
    expect(a.f.android!.targetSdk).toBe(34);
    expect(a.r.findings.some((f) => f.ruleId === "SCAN-001")).toBe(false);
    expect(a.r.findings.some((f) => f.ruleId === "AND-SDK-001" && f.severity === "blocker")).toBe(true);
    rmSync(dir, { recursive: true, force: true });
  });
  it("stays silent on every passing sample", () => {
    for (const n of ["ios-pass", "ios-generated", "android-pass", "macos-pass", "ios-catalyst", "apple-xcconfig", "rn-app", "expo-managed"])
      for (const x of scan(join(FIX, n))) expect([n, x.r.findings.filter((f) => f.ruleId === "SCAN-001").map((f) => f.message)]).toEqual([n, []]);
  });
});
