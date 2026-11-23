import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { buildProtoXml, buildZip, plistXml } from "../../../packages/core/test/builders";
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
});
