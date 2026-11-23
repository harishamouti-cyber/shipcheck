import { describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BUILTIN_RULES, detectFramework, parseInput, parseProtoXml, runRules, toMarkdown, toSarif, toText, type ScanReport } from "../src/index.js";
import { buildAxml, buildElf, buildProtoXml, buildZip, plistXml, writeTmp, type El } from "./builders.js";

const FIX = join(__dirname, "..", "..", "..", "fixtures");
const NOW = new Date("2026-11-23T00:00:00Z");
const tmp = mkdtempSync(join(tmpdir(), "shipcheck-p8-"));

function scan(name: string, platform?: "ios" | "android"): ScanReport[] {
  return parseInput(join(FIX, name), { platform }).map((f) => runRules(f, { now: NOW }));
}
const ruleIds = (r: ScanReport) => [...new Set(r.findings.map((f) => f.ruleId))];
const byRule = (r: ScanReport, id: string) => r.findings.filter((f) => f.ruleId === id);

const NEW_RULES = ["IOS-PERM-003", "IOS-PRIV-004", "IOS-ACCT-001", "IOS-LOGIN-001", "IOS-AI-001", "AND-PERM-002", "AND-AI-001"];

describe("Phase 8 rules: metadata", () => {
  it("every new rule is registered with a source link, verification date and honest confidence", () => {
    for (const id of NEW_RULES) {
      const rule = BUILTIN_RULES.find((r) => r.id === id)!;
      expect(rule, id).toBeDefined();
      expect(rule.sourceUrl).toMatch(/^https:\/\/(developer\.apple\.com|support\.google\.com)\//);
      expect(rule.lastVerified).toBe("2026-11-23");
      expect(rule.confidence).toBe("likely"); // all heuristics
    }
  });
});

describe("iOS account, login, AI and tracking rules", () => {
  it("failing app trips IOS-PERM-003, PRIV-004, ACCT-001, LOGIN-001 and AI-001", () => {
    const [r] = scan("ios-social-ai-fail");
    const got = ruleIds(r!);
    for (const id of ["IOS-PERM-003", "IOS-PRIV-004", "IOS-ACCT-001", "IOS-LOGIN-001", "IOS-AI-001"]) expect(got, id).toContain(id);
    expect(byRule(r!, "IOS-PERM-003")[0]!.message).toContain("NSBluetoothAlwaysUsageDescription");
    expect(byRule(r!, "IOS-PERM-003")[0]!.evidence[0]).toMatchObject({ file: "Chat/Info.plist", line: 8 });
    expect(byRule(r!, "IOS-PRIV-004")[0]!.message).toContain("Meta (Facebook) SDK");
    expect(byRule(r!, "IOS-LOGIN-001")[0]!.evidence[0]).toMatchObject({ file: "Chat/SignInView.swift", line: 17 });
    expect(byRule(r!, "IOS-AI-001")[0]!.evidence[0]).toMatchObject({ file: "Chat/AssistantClient.swift", line: 4 });
    // all are warnings/info, never blockers: these are heuristics
    expect(r!.findings.filter((f) => NEW_RULES.includes(f.ruleId)).every((f) => f.severity !== "blocker" && f.confidence === "likely")).toBe(true);
  });

  it("passing app (Sign in with Apple, delete account, AI consent, ATT set up) is clean", () => {
    const [r] = scan("ios-social-ai-pass");
    expect(r!.findings).toEqual([]);
    expect(r!.summary.score).toBe(100);
  });

  it("asks for tracking but no manifest declares it → second IOS-PRIV-004 case", () => {
    const facts = parseInput(join(FIX, "ios-social-ai-pass"))[0]!;
    facts.ios!.privacyManifests = facts.ios!.privacyManifests.map((m) => ({ ...m, data: { ...m.data, NSPrivacyTracking: false } }));
    const r = runRules(facts, { now: NOW });
    expect(byRule(r, "IOS-PRIV-004")[0]!.message).toContain("NSPrivacyTracking");
  });
});

describe("Android AI and unused-permission rules", () => {
  it("failing app: Gemini without a report button, READ_CONTACTS unused", () => {
    const [r] = scan("android-ai-fail");
    expect(ruleIds(r!)).toEqual(expect.arrayContaining(["AND-AI-001", "AND-PERM-002"]));
    const perm = byRule(r!, "AND-PERM-002");
    expect(perm).toHaveLength(1); // CAMERA is used through CameraX
    expect(perm[0]!.message).toContain("READ_CONTACTS");
    expect(perm[0]!.evidence[0]).toMatchObject({ file: "app/src/main/AndroidManifest.xml", line: 5 });
    expect(byRule(r!, "AND-AI-001")[0]!.evidence[0]!.file).toBe("app/build.gradle.kts");
  });

  it("passing app has a report flow and uses every permission", () => {
    const [r] = scan("android-ai-pass");
    expect(r!.findings).toEqual([]);
  });

  it("does not judge unused permissions in a built APK (SDK manifests are merged in)", () => {
    const apk = buildZip([{ name: "AndroidManifest.xml", data: buildAxml(manifest(36, [perm("READ_CONTACTS")])) }]);
    const [r] = parseInput(writeTmp(join(tmp, "perm.apk"), apk)).map((f) => runRules(f, { now: NOW }));
    expect(byRule(r!, "AND-PERM-002")).toEqual([]);
  });
});

describe("framework detection: rules look in the right places", () => {
  it("Flutter: Dart code under lib/ is scanned for plugins, AI consent, reporting and login", () => {
    const [ios, android] = scan("flutter-chat");
    expect(ios!.facts.framework).toBe("flutter");
    const facts = parseInput(join(FIX, "flutter-chat"), { platform: "ios" })[0]!;
    expect(facts.signals!.searched).toContain("Dart");
    expect(facts.ios!.usesProtectedResources.find((u) => u.key === "camera")).toMatchObject({ origin: "plugin", evidence: { file: "lib/main.dart", line: 10 } });
    // Gemini with consent text, Sign in with Apple, and deletion → none of the new iOS warnings
    for (const id of ["IOS-AI-001", "IOS-LOGIN-001", "IOS-ACCT-001", "IOS-PERM-003"]) expect(byRule(ios!, id), id).toEqual([]);
    expect(byRule(android!, "AND-AI-001")).toEqual([]);
    // CAMERA used via the Dart image_picker call; READ_CONTACTS isn't
    expect(byRule(android!, "AND-PERM-002").map((f) => f.message).join()).toMatch(/READ_CONTACTS/);
    expect(byRule(android!, "AND-PERM-002").map((f) => f.message).join()).not.toMatch(/CAMERA/);
  });

  it("React Native: TypeScript under src/ is scanned and npm deps count", () => {
    const [ios, android] = scan("rn-app");
    expect(ios!.facts.framework).toBe("react-native");
    expect(ruleIds(ios!)).toEqual(expect.arrayContaining(["IOS-AI-001", "IOS-LOGIN-001", "IOS-ACCT-001", "IOS-PERM-003"]));
    expect(byRule(ios!, "IOS-PERM-003")[0]!.message).toContain("NSLocationWhenInUseUsageDescription");
    expect(byRule(ios!, "IOS-PERM-003").some((f) => f.message.includes("Camera"))).toBe(false); // vision-camera
    expect(byRule(ios!, "IOS-AI-001")[0]!.evidence[0]!.file).toBe("package.json");
    expect(ruleIds(android!)).toEqual(expect.arrayContaining(["AND-AI-001", "AND-PERM-002"]));
  });

  it("Expo managed project (no ios/ or android/): reads app.json and its config plugins", () => {
    const [ios, android] = scan("expo-managed");
    expect([ios!.facts.inputKind, ios!.facts.framework, ios!.facts.bundleId, ios!.facts.version]).toEqual(["expo-config", "expo", "com.example.snapnotes", "2.3.0"]);
    expect([android!.facts.inputKind, android!.facts.bundleId]).toEqual(["expo-config", "com.example.snapnotes"]);
    // expo-camera's default microphone string is added but nothing records audio
    expect(byRule(ios!, "IOS-PERM-003")[0]!.message).toContain("NSMicrophoneUsageDescription");
    expect(byRule(ios!, "IOS-EXP-001")).toEqual([]); // ios.config.usesNonExemptEncryption
    expect(byRule(ios!, "IOS-PRIV-001")).toEqual([]); // assembled at prebuild → not audited, not guessed
    expect(ios!.facts.notAudited.join(" ")).toContain("prebuild");
    // targetSdk from expo-build-properties
    expect(byRule(android!, "AND-SDK-001")[0]!.message).toContain("targetSdk is 35");
    expect(byRule(android!, "AND-SDK-001")[0]!.evidence[0]!.file).toBe("app.json");
    expect(byRule(android!, "AND-PERM-002")[0]!.message).toContain("RECORD_AUDIO");
  });

  it("detectFramework: Flutter needs the Flutter SDK; Expo is found from app.json too", () => {
    expect(detectFramework(join(FIX, "flutter-chat"))).toBe("flutter");
    expect(detectFramework(join(FIX, "rn-app"))).toBe("react-native");
    expect(detectFramework(join(FIX, "expo-managed"))).toBe("expo");
    expect(detectFramework(join(FIX, "ios-pass"))).toBe("native");
  });
});

// ---------------------------------------------------------------- built binaries

const manifest = (targetSdk: number, extra: El[] = [], app: El[] = []): El => ({
  tag: "manifest",
  attrs: { package: "com.example.bundle", versionName: "5.0" },
  children: [{ tag: "uses-sdk", attrs: { minSdkVersion: 24, targetSdkVersion: targetSdk } }, ...extra, { tag: "application", children: app }],
});
const perm = (n: string): El => ({ tag: "uses-permission", attrs: { name: `android.permission.${n}` } });
const dex = (...strings: string[]) => Buffer.concat([Buffer.from("dex\n035\0"), ...strings.map((s) => Buffer.from(`\0${s}\0`, "latin1"))]);

describe("Android App Bundle (.aab)", () => {
  it("decodes the protobuf manifest (numbers, hex flags, strings)", () => {
    const tree = parseProtoXml(buildProtoXml(manifest(35, [perm("CAMERA")], [{ tag: "service", attrs: { name: ".Player", foregroundServiceType: "0x2" } }])));
    const m = tree.children[0]!;
    expect(m.tag).toBe("manifest");
    expect(m.attrs.package).toBe("com.example.bundle");
    expect(m.children[0]!.attrs.targetSdkVersion).toBe(35);
    expect(m.children[1]!.attrs.name).toBe("android.permission.CAMERA");
    expect(m.children[2]!.children[0]!.attrs.foregroundServiceType).toBe(2);
  });

  it("scans a bundle: base + feature manifests, root/META-INF versions, DEX SDKs and strings, Flutter", () => {
    const aab = buildZip([
      { name: "BundleConfig.pb", data: Buffer.from([0x0a, 0x00]) },
      {
        name: "base/manifest/AndroidManifest.xml",
        data: buildProtoXml(manifest(34, [perm("FOREGROUND_SERVICE")], [
          { tag: "service", attrs: { name: "com.example.bundle.Player", foregroundServiceType: "0x2" } },
        ])),
      },
      { name: "camera_feature/manifest/AndroidManifest.xml", data: buildProtoXml({ tag: "manifest", attrs: { package: "com.example.bundle" }, children: [perm("ACCESS_BACKGROUND_LOCATION")] }) },
      { name: "base/root/META-INF/com.android.billingclient_billing.version", data: "7.0.0" },
      { name: "base/dex/classes.dex", data: dex("Lcom/appsflyer/AppsFlyerLib;", "https://api.openai.com/v1/chat/completions", "Create account") },
      { name: "base/lib/arm64-v8a/libflutter.so", data: buildElf(0x4000) },
      { name: "base/lib/arm64-v8a/libapp.so", data: buildElf(0x1000) },
      { name: "base/assets/flutter_assets/AssetManifest.bin", data: "x" },
    ]);
    const facts = parseInput(writeTmp(join(tmp, "app.aab"), aab))[0]!;
    expect(facts).toMatchObject({ inputKind: "aab", framework: "flutter", bundleId: "com.example.bundle", version: "5.0" });
    expect(facts.android!.permissions).toContain("android.permission.ACCESS_BACKGROUND_LOCATION");
    expect(facts.android!.manifest.permissionEvidence!["android.permission.ACCESS_BACKGROUND_LOCATION"]!.file).toBe("camera_feature/manifest/AndroidManifest.xml");
    expect(facts.android!.linkedSdks.map((s) => s.id)).toContain("appsflyer");
    expect(facts.signals!.aiProviders[0]).toMatchObject({ id: "openai", via: "binary", evidence: { file: "base/dex/classes.dex" } });

    const r = runRules(facts, { now: NOW });
    const got = ruleIds(r);
    expect(got).toEqual(expect.arrayContaining(["AND-SDK-001", "AND-FGS-001", "AND-BILL-001", "AND-PERM-001", "AND-16KB-001", "AND-AI-001"]));
    expect(byRule(r, "AND-SDK-001")[0]!.evidence[0]!.file).toBe("base/manifest/AndroidManifest.xml");
    expect(byRule(r, "AND-BILL-001")[0]!.message).toContain("7.0.0");
    expect(byRule(r, "AND-16KB-001")[0]!.evidence.map((e) => e.file).join()).toContain("libapp.so");
    expect(got).not.toContain("AND-PERM-002"); // can't judge "unused" from a bundle
  });

  it("explains what's wrong when the file isn't a bundle", () => {
    const bad = writeTmp(join(tmp, "bad.aab"), buildZip([{ name: "AndroidManifest.xml", data: "x" }]));
    expect(() => parseInput(bad)).toThrow(/base\/manifest\/AndroidManifest\.xml/);
  });

  it("output formats show new rules and the .aab input", () => {
    const aab = buildZip([
      { name: "base/manifest/AndroidManifest.xml", data: buildProtoXml(manifest(36)) },
      { name: "base/dex/classes.dex", data: dex("https://generativelanguage.googleapis.com/v1beta/models") },
    ]);
    const r = parseInput(writeTmp(join(tmp, "ai.aab"), aab)).map((f) => runRules(f, { now: NOW }))[0]!;
    expect(ruleIds(r)).toEqual(["AND-AI-001"]);
    expect(toText([r])).toContain("AND-AI-001");
    expect(toMarkdown([r])).toContain("AND-AI-001");
    const sarif = toSarif([r]) as { runs: { tool: { driver: { rules: { id: string }[] } }; results: { ruleId: string }[] }[] };
    expect(sarif.runs[0]!.results.map((x) => x.ruleId)).toContain("AND-AI-001");
  });
});

describe("framework detection in built binaries", () => {
  it("APK with a React Native JS bundle: the bundle is searched", () => {
    const apk = buildZip([
      { name: "AndroidManifest.xml", data: buildAxml(manifest(36)) },
      { name: "assets/index.android.bundle", data: "var a='https://api.anthropic.com/v1/messages';var b='Report this response';" },
      { name: "lib/arm64-v8a/libhermes.so", data: buildElf(0x4000) },
    ]);
    const f = parseInput(writeTmp(join(tmp, "rn.apk"), apk))[0]!;
    expect(f.framework).toBe("react-native");
    expect(f.frameworkEvidence!.file).toBe("assets/index.android.bundle");
    expect(f.signals!.searched).toContain("JS bundle");
    expect(f.signals!.aiProviders[0]!.id).toBe("anthropic");
    expect(byRule(runRules(f, { now: NOW }), "AND-AI-001")).toEqual([]); // report text found in the bundle
  });

  it("IPA built with Expo: framework from EXConstants.bundle, JS bundle searched for consent", () => {
    const ipa = buildZip([
      { name: "Payload/Snap.app/Info.plist", data: plistXml("<key>CFBundleIdentifier</key><string>com.example.snap</string><key>CFBundleExecutable</key><string>Snap</string>") },
      { name: "Payload/Snap.app/Snap", data: Buffer.from("\0\0binary\0\0") },
      { name: "Payload/Snap.app/main.jsbundle", data: "fetch('https://api.openai.com/v1/responses');" },
      { name: "Payload/Snap.app/EXConstants.bundle/app.config", data: "{}" },
    ]);
    const f = parseInput(writeTmp(join(tmp, "snap.ipa"), ipa))[0]!;
    expect(f.framework).toBe("expo");
    const r = runRules(f, { now: NOW });
    expect(byRule(r, "IOS-AI-001")[0]!.evidence[0]!.file).toBe("Payload/Snap.app/main.jsbundle");
    expect(byRule(r, "IOS-PERM-003")).toEqual([]); // binaries: not judged
  });
});
