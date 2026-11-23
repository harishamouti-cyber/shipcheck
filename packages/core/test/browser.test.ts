import { describe, expect, it, beforeAll } from "vitest";
import { execSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createContext, runInContext } from "node:vm";
import { buildMachO, buildZip, plistXml, plistDict } from "./builders.js";

/**
 * The in-browser scanner: the built Web Worker bundle runs in a bare sandbox with no Node built-ins
 * (no require, no Buffer, no fs), the way a browser runs it, and must scan builds from memory.
 */
const BUNDLE = join(__dirname, "..", "dist", "browser", "okayed-scanner.js");
type Reply = { id: number; reports?: { facts: { platform: string; inputKind: string; bundleId?: string; root: string }; findings: { ruleId: string }[] }[]; error?: string };

let post: (file: { name: string; bytes: Buffer }, distribution?: string) => Promise<Reply>;

beforeAll(() => {
  if (!existsSync(BUNDLE)) execSync("node build-browser.mjs", { cwd: join(__dirname, ".."), stdio: "ignore" });
  const code = readFileSync(BUNDLE, "utf8");
  let reply: (r: Reply) => void = () => {};
  const self: Record<string, unknown> = { postMessage: (r: Reply) => reply(r) };
  const ctx = createContext({ self, TextDecoder, TextEncoder, Uint8Array, ArrayBuffer, DataView, console, setTimeout, queueMicrotask });
  (ctx as Record<string, unknown>).globalThis = ctx;
  runInContext(code, ctx);
  expect(typeof self.onmessage).toBe("function");
  expect((ctx as Record<string, unknown>).require).toBeUndefined();
  let id = 0;
  post = (file, distribution) =>
    new Promise((resolve) => {
      reply = resolve;
      const blob = { name: file.name, arrayBuffer: async () => file.bytes.buffer.slice(file.bytes.byteOffset, file.bytes.byteOffset + file.bytes.byteLength) };
      (self.onmessage as (e: { data: unknown }) => void)({ data: { id: ++id, file: blob, distribution } });
    });
}, 60_000);

describe("in-browser scanner bundle", () => {
  it("scans an .ipa from memory (deflated entries, plist, binary symbols)", async () => {
    const ipa = buildZip([
      { name: "Payload/Demo.app/Info.plist", data: plistXml(`<key>CFBundleIdentifier</key><string>com.example.web</string><key>CFBundleExecutable</key><string>Demo</string>`) },
      { name: "Payload/Demo.app/Demo", data: Buffer.from("\0_OBJC_CLASS_$_AVCaptureDeviceInput\0NSUserDefaults\0") },
    ]);
    const r = await post({ name: "Demo.ipa", bytes: ipa });
    expect(r.error).toBeUndefined();
    expect(r.reports![0]!.facts).toMatchObject({ platform: "ios", inputKind: "ipa", bundleId: "com.example.web", root: "Demo.ipa" });
    expect(r.reports![0]!.findings.map((f) => f.ruleId)).toContain("IOS-PERM-001");
  });

  it("scans a zipped Mac app with code signatures", async () => {
    const zip = buildZip([
      { name: "Notes.app/Contents/Info.plist", data: plistDict({ CFBundleIdentifier: "com.example.notes", CFBundleExecutable: "Notes" }) },
      { name: "Notes.app/Contents/MacOS/Notes", data: buildMachO({ teamId: "ABCDE12345", authority: "Apple Distribution: Jane (ABCDE12345)", entitlements: {} }) },
    ]);
    const r = await post({ name: "Notes.app.zip", bytes: zip }, "app-store");
    expect(r.error).toBeUndefined();
    expect(r.reports![0]!.facts).toMatchObject({ platform: "macos", inputKind: "mac-app" });
    expect(r.reports![0]!.findings.map((f) => f.ruleId)).toContain("MAC-SBX-001");
  });

  it("explains files it can't read", async () => {
    const r = await post({ name: "notes.txt", bytes: Buffer.from("hi") });
    expect(r.error).toMatch(/Choose an \.ipa/);
    const bad = await post({ name: "broken.apk", bytes: Buffer.from("not a zip") });
    expect(bad.error).toMatch(/ZIP/);
  });
});
