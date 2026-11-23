import { describe, expect, it } from "vitest";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parseInput, runRules, type ScanReport } from "../src/index.js";
import { buildZip, plistXml } from "./builders.js";

/** Rules for the most common real rejection reasons (Phase 10). Each gets a failing and a passing case. */
const FIX = join(__dirname, "..", "..", "..", "fixtures");
const NOW = new Date("2026-11-23T00:00:00Z");
const byRule = (r: ScanReport, id: string) => r.findings.filter((f) => f.ruleId === id);

/** Copy a fixture, apply edits (path → content, or a function of the old content), scan it. */
function variant(fixture: string, edits: Record<string, string | ((old: string) => string) | null>): ScanReport {
  const dir = mkdtempSync(join(tmpdir(), "shipcheck-p10-"));
  cpSync(join(FIX, fixture), dir, { recursive: true });
  for (const [p, e] of Object.entries(edits)) {
    const full = join(dir, p);
    if (e === null) rmSync(full, { force: true });
    else {
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, typeof e === "function" ? e(readFileSync(full, "utf8")) : e);
    }
  }
  const [r] = parseInput(dir).map((f) => runRules(f, { now: NOW }));
  rmSync(dir, { recursive: true, force: true });
  return r!;
}
const addPlist = (xml: string) => (old: string) => old.replace(/<\/dict>\s*<\/plist>\s*$/, `${xml}\n</dict>\n</plist>\n`);

describe("IOS-SDK-001: SDK minimum (Xcode 26 / iOS 26 SDK)", () => {
  const ipa = (sdk: string) => {
    const dir = mkdtempSync(join(tmpdir(), "shipcheck-sdk-"));
    const p = join(dir, "a.ipa");
    writeFileSync(p, buildZip([
      { name: "Payload/A.app/Info.plist", data: plistXml(`<key>CFBundleIdentifier</key><string>com.example.sdk</string><key>CFBundleExecutable</key><string>A</string><key>DTSDKName</key><string>${sdk}</string><key>DTXcode</key><string>1640</string>`) },
      { name: "Payload/A.app/A", data: "bin" },
    ]));
    return runRules(parseInput(p)[0]!, { now: NOW });
  };
  it("blocks an IPA built with an older SDK", () => {
    const f = byRule(ipa("iphoneos18.4"), "IOS-SDK-001");
    expect(f[0]).toMatchObject({ severity: "blocker", confidence: "certain" });
    expect(f[0]!.message).toMatch(/iphoneos18\.4 SDK with Xcode 16\.4/);
  });
  it("passes an IPA built with the iOS 26 SDK", () => {
    expect(byRule(ipa("iphoneos26.1"), "IOS-SDK-001")).toEqual([]);
  });
});

describe("IOS-DEMO-001: demo account for App Review", () => {
  it("warns when the app has a sign-in and review_information has no demo account", () => {
    const r = variant("ios-social-ai-pass", { "fastlane/metadata/review_information/notes.txt": "Thanks for reviewing!" });
    expect(byRule(r, "IOS-DEMO-001")[0]).toMatchObject({ severity: "warning", confidence: "likely" });
  });
  it("passes with a demo account, or notes that describe one", () => {
    const ok = variant("ios-social-ai-pass", {
      "fastlane/metadata/review_information/demo_user.txt": "review@example-app.dev",
      "fastlane/metadata/review_information/demo_password.txt": "x",
    });
    expect(byRule(ok, "IOS-DEMO-001")).toEqual([]);
    const notes = variant("ios-social-ai-pass", { "fastlane/metadata/review_information/notes.txt": "Use the demo mode button on the sign-in screen." });
    expect(byRule(notes, "IOS-DEMO-001")).toEqual([]);
  });
});

describe("IOS-PRIV-006: privacy policy link", () => {
  it("warns when the listing has no privacy URL and the app has no link", () => {
    const r = variant("ios-pass", { "fastlane/metadata/en-US/privacy_url.txt": null, "Demo/LegalLinks.swift": null });
    const f = byRule(r, "IOS-PRIV-006").map((x) => `${x.severity}:${x.message}`).join("\n");
    expect(f).toMatch(/warning:No privacy policy URL in the App Store metadata/);
    expect(f).toMatch(/info:No privacy policy link was found inside the app/);
  });
});

describe("IOS-IAP-001: restore purchases", () => {
  const paywall = `import StoreKit\nfunc load() async throws {\n  let products = try await Product.products(for: ["pro.monthly"])\n  _ = try await products[0].purchase()\n}\nlet label = "Start your free trial"\n`;
  it("warns when subscriptions are sold with no restore option", () => {
    const f = byRule(variant("ios-pass", { "Demo/Paywall.swift": paywall }), "IOS-IAP-001");
    expect(f[0]).toMatchObject({ severity: "warning", confidence: "likely" });
    expect(f[0]!.evidence[0]).toMatchObject({ file: "Demo/Paywall.swift" });
  });
  it("passes when the app can restore purchases", () => {
    expect(byRule(variant("ios-pass", { "Demo/Paywall.swift": paywall + "func restore() async { try? await AppStore.sync() }\n" }), "IOS-IAP-001")).toEqual([]);
  });
});

describe("IOS-BG-001: background modes", () => {
  const modes = addPlist("<key>UIBackgroundModes</key><array><string>audio</string><string>location</string></array>");
  it("flags each declared mode the code never uses", () => {
    const r = variant("ios-pass", { "Demo/Info.plist": modes, "Demo/Player.swift": "import AVFoundation\nlet player = AVPlayer()\n" });
    const f = byRule(r, "IOS-BG-001");
    expect(f).toHaveLength(1);
    expect(f[0]!.message).toMatch(/"location"/);
    expect(f[0]!.evidence[0]!.file).toBe("Demo/Info.plist");
  });
  it("passes when every mode is used", () => {
    const r = variant("ios-pass", { "Demo/Info.plist": modes, "Demo/Player.swift": "import AVFoundation\nimport CoreLocation\nlet player = AVPlayer()\nfunc go(m: CLLocationManager) { m.allowsBackgroundLocationUpdates = true; m.startUpdatingLocation() }\n" });
    expect(byRule(r, "IOS-BG-001")).toEqual([]);
  });
});

describe("IOS-UGC-001 / AND-UGC-001: user-generated content", () => {
  const feed = `import SwiftUI\nstruct Feed: View { var body: some View { TextField("Write a comment", text: .constant("")) } }\n`;
  it("warns when people can post but can't report or block (iOS)", () => {
    const f = byRule(variant("ios-pass", { "Demo/Feed.swift": feed }), "IOS-UGC-001");
    expect(f[0]!.message).toMatch(/a way to report content or a way to block users/);
  });
  it("passes with report and block tools (iOS)", () => {
    const ok = feed + `let actions = ["Report post", "Block user"]\n`;
    expect(byRule(variant("ios-pass", { "Demo/Feed.swift": ok }), "IOS-UGC-001")).toEqual([]);
  });
  it("same rule on Android (Play UGC policy)", () => {
    const kt = (extra: string) => `package com.example.run\nclass Feed {\n  fun submit(text: String) = createComment(text)\n  ${extra}\n}\n`;
    const path = "app/src/main/java/com/example/run/Feed.kt";
    expect(byRule(variant("android-pass", { [path]: kt("") }), "AND-UGC-001")).toHaveLength(1);
    expect(byRule(variant("android-pass", { [path]: kt('val menu = listOf("Report post", "Block user")') }), "AND-UGC-001")).toEqual([]);
  });
});

describe("AND-ACCT-001: Play account deletion", () => {
  const path = "app/src/main/java/com/example/run/Auth.kt";
  it("warns when Android users can sign up but not delete their account", () => {
    const r = variant("android-pass", { [path]: "package com.example.run\nfun signUp(e: String, p: String) = auth.createUserWithEmailAndPassword(e, p)\n" });
    expect(byRule(r, "AND-ACCT-001")[0]).toMatchObject({ severity: "warning", confidence: "likely" });
  });
  it("passes with in-app deletion", () => {
    const r = variant("android-pass", { [path]: "package com.example.run\nfun signUp(e: String, p: String) = auth.createUserWithEmailAndPassword(e, p)\nfun deleteAccount() = auth.currentUser?.delete()\n" });
    expect(byRule(r, "AND-ACCT-001")).toEqual([]);
  });
});
