import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { buildCpio, buildMachO, buildProtoXml, buildXar, buildZip, plistDict, plistXml } from "../../../packages/core/test/builders";
import { gzipSync } from "node:zlib";
import { BinaryScanError, scanUploadedBinary } from "../lib/scan-binary";

/** Browser .ipa/.apk/.aab upload: scanned on the server, then deleted (spec §12). */

const stream = (buf: Buffer, chunk = 64 * 1024) =>
  new ReadableStream<Uint8Array>({
    start(c) {
      for (let i = 0; i < buf.length; i += chunk) c.enqueue(new Uint8Array(buf.subarray(i, i + chunk)));
      c.close();
    },
  });

const ipa = () =>
  buildZip([
    {
      name: "Payload/Demo.app/Info.plist",
      data: plistXml(`<key>CFBundleIdentifier</key><string>com.example.upload</string><key>CFBundleShortVersionString</key><string>2.1</string><key>CFBundleExecutable</key><string>Demo</string>`),
    },
    { name: "Payload/Demo.app/Demo", data: "AVCaptureDevice requestAccessForMediaType" },
  ]);

describe("scanUploadedBinary", () => {
  it("scans an .ipa and deletes it afterwards", async () => {
    let deleted = "";
    const reports = await scanUploadedBinary(stream(ipa()), "MyApp-2.1.ipa", { onDeleted: (p) => (deleted = p) });
    expect(reports).toHaveLength(1);
    expect(reports[0]!.facts).toMatchObject({ platform: "ios", inputKind: "ipa", bundleId: "com.example.upload", root: "MyApp-2.1.ipa" });
    expect(reports[0]!.findings.length).toBeGreaterThan(0);
    expect(deleted).toMatch(/upload\.ipa$/);
    expect(existsSync(deleted)).toBe(false);
  });

  it("scans an Android App Bundle (.aab) and deletes it afterwards", async () => {
    let deleted = "";
    const aab = buildZip([
      {
        name: "base/manifest/AndroidManifest.xml",
        data: buildProtoXml({
          tag: "manifest",
          attrs: { package: "com.example.bundle", versionName: "3.0" },
          children: [{ tag: "uses-sdk", attrs: { minSdkVersion: 24, targetSdkVersion: 34 } }, { tag: "application" }],
        }),
      },
    ]);
    const reports = await scanUploadedBinary(stream(aab), "app-release.aab", { onDeleted: (p) => (deleted = p) });
    expect(reports[0]!.facts).toMatchObject({ platform: "android", inputKind: "aab", bundleId: "com.example.bundle", version: "3.0" });
    expect(reports[0]!.findings.map((f) => f.ruleId)).toContain("AND-SDK-001");
    expect(deleted).toMatch(/upload\.aab$/);
    expect(existsSync(deleted)).toBe(false);
  });

  it("deletes the file even when it can't be parsed", async () => {
    let deleted = "";
    const err = await scanUploadedBinary(stream(Buffer.from("not a zip at all")), "broken.apk", { onDeleted: (p) => (deleted = p) }).catch((e) => e);
    expect(err).toBeInstanceOf(BinaryScanError);
    expect((err as BinaryScanError).status).toBe(422);
    expect(existsSync(deleted)).toBe(false);
  });

  it("stops oversized uploads mid-stream and deletes the partial file", async () => {
    let deleted = "";
    const err = await scanUploadedBinary(stream(Buffer.alloc(300_000)), "big.ipa", { maxBytes: 100_000, onDeleted: (p) => (deleted = p) }).catch((e) => e);
    expect((err as BinaryScanError).status).toBe(413);
    expect(existsSync(deleted)).toBe(false);
  });

  it("rejects other file types without writing anything", async () => {
    const err = await scanUploadedBinary(stream(Buffer.from("x")), "app.xapk").catch((e) => e);
    expect((err as BinaryScanError).status).toBe(415);
    const empty = await scanUploadedBinary(stream(Buffer.alloc(0)), "app.ipa").catch((e) => e);
    expect((empty as BinaryScanError).status).toBe(400);
  });

  const macApp = (sandboxed: boolean) => [
    { name: "Notes.app/Contents/Info.plist", data: plistDict({ CFBundleIdentifier: "com.example.notes", CFBundleExecutable: "Notes", CFBundleShortVersionString: "1.0", ITSAppUsesNonExemptEncryption: false }) },
    { name: "Notes.app/Contents/MacOS/Notes", data: buildMachO({ teamId: "ABCDE12345", authority: "Developer ID Application: Jane (ABCDE12345)", timestamp: true, flags: 0x10000, entitlements: sandboxed ? { "com.apple.security.app-sandbox": true } : {} }) },
    { name: "Notes.app/Contents/Resources/PrivacyInfo.xcprivacy", data: plistDict({}) },
    { name: "Notes.app/Contents/CodeResources", data: "ticket" },
  ];

  it("scans a zipped Mac app; the dashboard's distribution choice decides the rules", async () => {
    let deleted = "";
    const zip = buildZip(macApp(false));
    const auto = await scanUploadedBinary(stream(zip), "Notes.app.zip", { onDeleted: (p) => (deleted = p) });
    expect(auto[0]!.facts).toMatchObject({ platform: "macos", inputKind: "mac-app", bundleId: "com.example.notes", distribution: "direct" });
    expect(auto[0]!.findings).toEqual([]);
    expect(deleted).toMatch(/upload\.zip$/);
    expect(existsSync(deleted)).toBe(false);
    const store = await scanUploadedBinary(stream(zip), "Notes.app.zip", { distribution: "app-store" });
    expect(store[0]!.facts.distribution).toBe("app-store");
    expect(store[0]!.findings.map((f) => f.ruleId)).toContain("MAC-SBX-001");
  });

  it("scans a .pkg installer", async () => {
    const cpio = buildCpio(macApp(true).map((f) => ({ path: f.name, data: f.data })));
    const pkg = buildXar([{ path: "Payload", data: gzipSync(cpio) }], { cert: "Developer ID Installer: Jane (ABCDE12345)", timestamp: true });
    const r = await scanUploadedBinary(stream(pkg), "Notes-1.0.pkg");
    expect(r[0]!.facts).toMatchObject({ platform: "macos", inputKind: "pkg", bundleId: "com.example.notes" });
    expect(r[0]!.findings).toEqual([]);
  });

  it("explains a zip with no Mac app in it", async () => {
    const err = await scanUploadedBinary(stream(buildZip([{ name: "notes.txt", data: "hi" }])), "stuff.zip").catch((e) => e);
    expect((err as BinaryScanError).status).toBe(422);
    expect((err as Error).message).toMatch(/zipped Mac app: No macOS app was found/);
  });
});
