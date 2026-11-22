import { describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseInput, runRules, ZipArchive, parseAxml } from "../src/index.js";
import { minLoadAlignment } from "../src/util/elf.js";
import { buildAxml, buildElf, buildZip, plistXml, writeTmp, type El } from "./builders.js";

const NOW = new Date("2026-11-22T00:00:00Z");
const tmp = mkdtempSync(join(tmpdir(), "shipcheck-"));

const manifest = (targetSdk: number, extra: El[] = [], services: El[] = []): El => ({
  tag: "manifest",
  attrs: { package: "com.example.bin", versionName: "4.0" },
  children: [
    { tag: "uses-sdk", attrs: { minSdkVersion: 24, targetSdkVersion: targetSdk } },
    ...extra,
    { tag: "application", children: services },
  ],
});
const perm = (n: string): El => ({ tag: "uses-permission", attrs: { name: `android.permission.${n}` } });

describe("low-level readers", () => {
  it("round-trips Android binary XML", () => {
    const tree = parseAxml(buildAxml(manifest(35, [perm("CAMERA")])));
    const m = tree.children[0]!;
    expect(m.tag).toBe("manifest");
    expect(m.children[0]!.attrs.targetSdkVersion).toBe(35);
    expect(m.children[1]!.attrs.name).toBe("android.permission.CAMERA");
  });

  it("reads ELF LOAD alignment", () => {
    expect(minLoadAlignment(buildElf(0x1000))).toBe(0x1000);
    expect(minLoadAlignment(buildElf(0x4000))).toBe(0x4000);
    expect(minLoadAlignment(Buffer.from("not elf"))).toBeUndefined();
  });

  it("reads stored and deflated ZIP entries", () => {
    const z = new ZipArchive(buildZip([{ name: "a.txt", data: "hello" }, { name: "b.bin", data: "raw", store: true }]));
    expect(z.read("a.txt").toString()).toBe("hello");
    expect(z.read("b.bin").toString()).toBe("raw");
  });
});

describe("APK", () => {
  it("flags low targetSdk, untyped-permission FGS, old billing and 4 KB native libs", () => {
    const apk = buildZip([
      {
        name: "AndroidManifest.xml",
        data: buildAxml(manifest(
          33,
          [perm("FOREGROUND_SERVICE"), perm("ACCESS_BACKGROUND_LOCATION")],
          [
            { tag: "service", attrs: { name: "com.example.bin.Player", foregroundServiceType: 0x2 } }, // mediaPlayback
            { tag: "meta-data", attrs: { name: "com.google.android.play.billingclient.version", value: "6.2.1" } },
          ],
        )),
      },
      { name: "lib/arm64-v8a/libold.so", data: buildElf(0x1000) },
      { name: "lib/arm64-v8a/libnew.so", data: buildElf(0x4000) },
      { name: "lib/armeabi-v7a/libold32.so", data: buildElf(0x1000) }, // 32-bit: ignored
      { name: "META-INF/com.google.firebase_firebase-crashlytics.version", data: "19.0.0" },
    ]);
    const [facts] = parseInput(writeTmp(join(tmp, "bad.apk"), apk));
    expect(facts!.android!.linkedSdks.map((s) => s.id)).toContain("firebase-crashlytics");
    const r = runRules(facts!, { now: NOW });
    const got = r.findings.map((f) => `${f.ruleId}:${f.severity}`);
    expect(got).toContain("AND-SDK-001:blocker");
    expect(got).toContain("AND-BILL-001:blocker");
    expect(got).toContain("AND-PERM-001:warning");
    // targetSdk 33 < 34, so FGS type rules don't apply yet
    expect(got.some((g) => g.startsWith("AND-FGS-001"))).toBe(false);
    const k16 = r.findings.find((f) => f.ruleId === "AND-16KB-001")!;
    expect(k16.severity).toBe("warning"); // before the Feb 2027 deadline
    expect(k16.evidence.map((e) => e.file)).toEqual(["lib/arm64-v8a/libold.so"]);
    // after the deadline the same finding becomes a blocker
    const later = runRules(facts!, { now: new Date("2027-03-01") });
    expect(later.findings.find((f) => f.ruleId === "AND-16KB-001")!.severity).toBe("blocker");
  });

  it("decodes FGS type flags and checks the matching permission", () => {
    const apk = buildZip([{
      name: "AndroidManifest.xml",
      data: buildAxml(manifest(36, [perm("FOREGROUND_SERVICE"), perm("FOREGROUND_SERVICE_CAMERA")], [
        { tag: "service", attrs: { name: "com.example.bin.Rec", foregroundServiceType: 0x40 | 0x80 } }, // camera|microphone
      ])),
    }]);
    const [facts] = parseInput(writeTmp(join(tmp, "fgs.apk"), apk));
    expect(facts!.android!.manifest.services[0]!.foregroundServiceTypes).toEqual(["camera", "microphone"]);
    const msgs = runRules(facts!, { now: NOW }).findings.filter((f) => f.ruleId === "AND-FGS-001").map((f) => f.message).join("\n");
    expect(msgs).toContain("FOREGROUND_SERVICE_MICROPHONE");
    expect(msgs).not.toContain("FOREGROUND_SERVICE_CAMERA is not declared");
    expect(msgs).toContain("android.permission.CAMERA"); // runtime prerequisite
  });

  it("clean APK passes", () => {
    const apk = buildZip([
      { name: "AndroidManifest.xml", data: buildAxml(manifest(36, [perm("INTERNET")])) },
      { name: "lib/arm64-v8a/libok.so", data: buildElf(0x4000) },
    ]);
    const r = runRules(parseInput(writeTmp(join(tmp, "ok.apk"), apk))[0]!, { now: NOW });
    expect(r.findings).toEqual([]);
  });
});

describe("IPA", () => {
  const info = (extra = "") =>
    plistXml(`<key>CFBundleIdentifier</key><string>com.example.ipa</string><key>CFBundleShortVersionString</key><string>5.0</string><key>CFBundleExecutable</key><string>Demo</string>${extra}`);

  it("finds binary API use, missing purpose strings and SDKs without manifests", () => {
    const binary = Buffer.from("\0\0_OBJC_CLASS_$_AVCaptureDeviceInput\0_OBJC_CLASS_$_NSUserDefaults\0\0");
    const ipa = buildZip([
      { name: "Payload/Demo.app/Info.plist", data: info() },
      { name: "Payload/Demo.app/Demo", data: binary },
      { name: "Payload/Demo.app/Frameworks/SDWebImage.framework/SDWebImage", data: "bin" },
      { name: "Payload/Demo.app/Frameworks/Alamofire.framework/Alamofire", data: "bin" },
      { name: "Payload/Demo.app/Frameworks/Alamofire.framework/PrivacyInfo.xcprivacy", data: plistXml("") },
    ]);
    const [facts] = parseInput(writeTmp(join(tmp, "bad.ipa"), ipa));
    expect(facts!.bundleId).toBe("com.example.ipa");
    const r = runRules(facts!, { now: NOW });
    const perm = r.findings.find((f) => f.ruleId === "IOS-PERM-001")!;
    expect(perm.severity).toBe("blocker");
    expect(perm.confidence).toBe("likely"); // binary evidence
    const priv3 = r.findings.filter((f) => f.ruleId === "IOS-PRIV-003");
    expect(priv3).toHaveLength(1);
    expect(priv3[0]!.message).toContain("SDWebImage");
    expect(r.findings.some((f) => f.ruleId === "IOS-PRIV-001" && f.severity === "blocker")).toBe(true);
  });

  it("clean IPA passes", () => {
    const manifestXml = plistXml(`<key>NSPrivacyAccessedAPITypes</key><array><dict><key>NSPrivacyAccessedAPIType</key><string>NSPrivacyAccessedAPICategoryUserDefaults</string><key>NSPrivacyAccessedAPITypeReasons</key><array><string>CA92.1</string></array></dict></array>`);
    const ipa = buildZip([
      { name: "Payload/Demo.app/Info.plist", data: info(`<key>NSCameraUsageDescription</key><string>Scan documents with the camera to save them as PDFs.</string><key>ITSAppUsesNonExemptEncryption</key><false/>`) },
      { name: "Payload/Demo.app/Demo", data: Buffer.from("\0_OBJC_CLASS_$_AVCaptureDeviceInput\0NSUserDefaults\0") },
      { name: "Payload/Demo.app/PrivacyInfo.xcprivacy", data: manifestXml },
    ]);
    const r = runRules(parseInput(writeTmp(join(tmp, "ok.ipa"), ipa))[0]!, { now: NOW });
    expect(r.findings).toEqual([]);
  });
});
