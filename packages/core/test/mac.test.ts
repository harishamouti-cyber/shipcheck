import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync, copyFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import {
  decodeDerEntitlements,
  parseCpio,
  parseInput,
  parseMachO,
  primarySlice,
  runRules,
  toMarkdown,
  toSarif,
  type MacDistribution,
  type ScanReport,
} from "../src/index.js";
import { buildAsar, buildCpio, buildMachO, buildXar, buildZip, plistDict, type MachOSpec, type ZipFile } from "./builders.js";

const FIX = join(__dirname, "..", "..", "..", "fixtures");
const NOW = new Date("2026-11-23T00:00:00Z");
const ids = (r: ScanReport) => r.findings.map((f) => `${f.ruleId}:${f.severity}`);
const byRule = (r: ScanReport, id: string) => r.findings.filter((f) => f.ruleId === id);
const scan = (path: string, distribution?: MacDistribution) => parseInput(path, { distribution }).map((f) => runRules(f, { now: NOW }));

const SANDBOX = { "com.apple.security.app-sandbox": true };
const DEV_ID = "Developer ID Application: Jane Doe (ABCDE12345)";
const DIST = "Apple Distribution: Jane Doe (ABCDE12345)";
const RUNTIME = 0x10000;

// ---------------------------------------------------------------- built bundle helper

type AppSpec = {
  name?: string;
  bundleId?: string;
  plist?: Record<string, unknown>;
  main?: MachOSpec;
  frameworks?: { name: string; version?: string; spec?: MachOSpec; xpc?: { name: string; spec: MachOSpec }[]; files?: Record<string, string> }[];
  xpc?: { name: string; spec: MachOSpec }[];
  loginItems?: { name: string; spec: MachOSpec }[];
  files?: Record<string, Buffer | string>;
  stapled?: boolean;
};

/** Files of a macOS .app as [relative path, data | {link}] pairs. */
function appFiles(a: AppSpec): (ZipFile & { link?: string })[] {
  const name = a.name ?? "Demo";
  const A = `${name}.app/Contents`;
  const out: (ZipFile & { link?: string })[] = [];
  const bundle = (dir: string, id: string, exe: string, spec: MachOSpec, extra: Record<string, unknown> = {}) => {
    out.push({ name: `${dir}/Contents/Info.plist`, data: plistDict({ CFBundleIdentifier: id, CFBundleExecutable: exe, CFBundlePackageType: "APPL", CFBundleShortVersionString: "1.0", ...extra }) });
    out.push({ name: `${dir}/Contents/MacOS/${exe}`, data: buildMachO({ identifier: id, ...spec }) });
  };
  bundle(`${name}.app`, a.bundleId ?? "com.example.mac", name, a.main ?? {}, { ITSAppUsesNonExemptEncryption: false, ...a.plist });
  out.push({ name: `${A}/Resources/PrivacyInfo.xcprivacy`, data: plistDict({ NSPrivacyTracking: false }) });
  for (const x of a.xpc ?? []) bundle(`${A}/XPCServices/${x.name}.xpc`, `com.example.${x.name}`, x.name, x.spec);
  for (const l of a.loginItems ?? []) bundle(`${A}/Library/LoginItems/${l.name}.app`, `com.example.${l.name}`, l.name, l.spec);
  for (const fw of a.frameworks ?? []) {
    const v = fw.version ?? "A";
    const F = `${A}/Frameworks/${fw.name}.framework`;
    out.push({ name: `${F}/Versions/${v}/${fw.name}`, data: buildMachO({ fileType: "dylib", identifier: `org.${fw.name}`, ...fw.spec }) });
    out.push({ name: `${F}/Versions/${v}/Resources/Info.plist`, data: plistDict({ CFBundleIdentifier: `org.${fw.name}` }) });
    for (const [p, d] of Object.entries(fw.files ?? {})) out.push({ name: `${F}/Versions/${v}/${p}`, data: d });
    for (const x of fw.xpc ?? []) bundle(`${F}/Versions/${v}/XPCServices/${x.name}.xpc`, `org.${fw.name}.${x.name}`, x.name, x.spec);
    out.push({ name: `${F}/Versions/Current`, data: v, symlink: true, link: v });
    out.push({ name: `${F}/${fw.name}`, data: `Versions/Current/${fw.name}`, symlink: true, link: `Versions/Current/${fw.name}` });
    out.push({ name: `${F}/Resources`, data: "Versions/Current/Resources", symlink: true, link: "Versions/Current/Resources" });
  }
  for (const [p, d] of Object.entries(a.files ?? {})) out.push({ name: `${A}/${p}`, data: d });
  if (a.stapled !== false) out.push({ name: `${A}/CodeResources`, data: "ticket" });
  return out;
}

function tmp(): string {
  return mkdtempSync(join(tmpdir(), "shipcheck-mac-"));
}

/** Write the bundle as a real folder (with symlinks) and return the .app path. */
function writeApp(a: AppSpec): string {
  const dir = tmp();
  for (const f of appFiles(a)) {
    const p = join(dir, f.name);
    mkdirSync(join(p, ".."), { recursive: true });
    if (f.link !== undefined) symlinkSync(f.link, p);
    else writeFileSync(p, f.data);
  }
  return join(dir, `${a.name ?? "Demo"}.app`);
}

function writeZip(a: AppSpec): string {
  const p = join(tmp(), "Demo.zip");
  writeFileSync(p, buildZip(appFiles(a).map(({ link: _l, ...f }) => f)));
  return p;
}

function writePkg(a: AppSpec, opts: { cert?: string; timestamp?: boolean; scripts?: boolean } = {}): string {
  const cpio = buildCpio(appFiles(a).map((f) => (f.link !== undefined ? { path: f.name, link: f.link } : { path: f.name, data: f.data as Buffer | string, mode: 0o100755 })));
  const entries = [
    { path: "Distribution", data: Buffer.from("<installer-gui-script/>") },
    { path: "Demo.pkg/PackageInfo", data: Buffer.from('<pkg-info install-location="/Applications"/>') },
    { path: "Demo.pkg/Payload", data: gzipSync(cpio) },
    ...(opts.scripts ? [{ path: "Demo.pkg/Scripts", data: gzipSync(buildCpio([{ path: "postinstall", data: "#!/bin/sh\n" }])) }] : []),
  ];
  const p = join(tmp(), "Demo.pkg");
  writeFileSync(p, buildXar(entries, opts));
  return p;
}

/** A sandboxed, Apple-Distribution-signed app: what a clean Mac App Store build looks like. */
const STORE_APP: AppSpec = {
  main: { teamId: "ABCDE12345", authority: DIST, timestamp: true, entitlements: { ...SANDBOX, "com.apple.security.network.client": true }, strings: ["NSURLSessionDataTask"] },
  xpc: [{ name: "Thumbnailer", spec: { teamId: "ABCDE12345", authority: DIST, entitlements: SANDBOX } }],
  frameworks: [{ name: "PlotKit", spec: { teamId: "ABCDE12345", authority: DIST } }],
};

/** Sparkle and no sandbox: the classic Mac App Store rejection. */
const SPARKLE_APP: AppSpec = {
  plist: { SUFeedURL: "https://example.org/appcast.xml" },
  main: { teamId: "ABCDE12345", authority: DEV_ID, timestamp: true, flags: RUNTIME, entitlements: {}, strings: ["SPUStandardUpdaterController"] },
  frameworks: [{
    name: "Sparkle", version: "B",
    spec: { teamId: "ABCDE12345", authority: DEV_ID, timestamp: true, flags: RUNTIME },
    files: { Autoupdate: "" },
    xpc: [{ name: "Installer", spec: { teamId: "ABCDE12345", authority: DEV_ID, timestamp: true, flags: RUNTIME, entitlements: { "com.apple.security.temporary-exception.mach-lookup.global-name": ["x-spks"] } } }],
  }],
};

// ---------------------------------------------------------------- low-level readers

describe("Mach-O code signature (pure TypeScript, no codesign)", () => {
  it("reads entitlements, team, certificate, timestamp, flags, SDK and dylibs", () => {
    const bin = buildMachO({ teamId: "ABCDE12345", identifier: "com.example.x", flags: RUNTIME, authority: DEV_ID, timestamp: true, entitlements: SANDBOX, sdk: [15, 2], dylibs: ["@rpath/Sparkle.framework/Versions/B/Sparkle"] });
    const s = primarySlice(parseMachO(bin)!);
    expect(s.cpu).toBe("arm64");
    expect(s.fileType).toBe("execute");
    expect(s.platform).toBe("macos");
    expect(s.sdk).toBe("15.2");
    expect(s.dylibs).toContain("@rpath/Sparkle.framework/Versions/B/Sparkle");
    expect(s.signature).toMatchObject({ identifier: "com.example.x", teamId: "ABCDE12345", hardenedRuntime: true, adhoc: false, certKind: "developer-id", secureTimestamp: true, authority: DEV_ID });
    expect(s.signature!.entitlements).toEqual(SANDBOX);
  });

  it("reads universal (fat) binaries", () => {
    const thin = buildMachO({ teamId: "T1T1T1T1T1", entitlements: SANDBOX });
    const fat = Buffer.alloc(8 + 20);
    fat.writeUInt32BE(0xcafebabe, 0); fat.writeUInt32BE(1, 4);
    fat.writeUInt32BE(0x0100000c, 8); fat.writeUInt32BE(4096, 16); fat.writeUInt32BE(thin.length, 20);
    const buf = Buffer.concat([fat, Buffer.alloc(4096 - fat.length), thin]);
    expect(primarySlice(parseMachO(buf)!).signature?.teamId).toBe("T1T1T1T1T1");
  });

  it("decodes DER entitlements when there's no XML slot", () => {
    // [APPLICATION 16] { INTEGER 1, [CONTEXT 16] { SET { SEQ { "com.apple.security.app-sandbox", TRUE } } } }
    const kv = Buffer.concat([Buffer.from([0x0c, 30]), Buffer.from("com.apple.security.app-sandbox"), Buffer.from([0x01, 0x01, 0xff])]);
    const seq = Buffer.concat([Buffer.from([0x30, kv.length]), kv]);
    const dict = Buffer.concat([Buffer.from([0xb0, seq.length]), seq]);
    const body = Buffer.concat([Buffer.from([0x02, 0x01, 0x01]), dict]);
    const der = Buffer.concat([Buffer.from([0x70, body.length]), body]);
    expect(decodeDerEntitlements(der)).toEqual(SANDBOX);
    const s = primarySlice(parseMachO(buildMachO({ derEntitlements: der }))!);
    expect(s.signature!.entitlements).toEqual(SANDBOX);
  });

  it("marks unsigned and ad-hoc code", () => {
    expect(primarySlice(parseMachO(buildMachO({ unsigned: true }))!).signature).toBeUndefined();
    const adhoc = primarySlice(parseMachO(buildMachO({ flags: 0x2 }))!).signature!;
    expect(adhoc.adhoc).toBe(true);
    expect(adhoc.teamId).toBeUndefined();
  });

  it("reads odc cpio with symlinks", () => {
    const e = parseCpio(buildCpio([{ path: "a/b.txt", data: "hi" }, { path: "a/c", link: "b.txt" }]));
    expect(e.map((x) => x.path)).toEqual(["a/b.txt", "a/c"]);
    expect(e[1]!.mode & 0o170000).toBe(0o120000);
  });

  const codesign = process.platform === "darwin" && existsSync("/usr/bin/codesign");
  it.skipIf(!codesign)("matches `codesign` on a binary it signed (macOS only)", () => {
    const dir = tmp();
    const bin = join(dir, "tool");
    copyFileSync("/usr/bin/true", bin);
    writeFileSync(join(dir, "e.plist"), plistDict({ ...SANDBOX, "com.apple.security.inherit": true }));
    execFileSync("codesign", ["-s", "-", "-f", "--options", "runtime", "--entitlements", join(dir, "e.plist"), "-i", "com.example.tool", bin], { stdio: "ignore" });
    const ours = primarySlice(parseMachO(readFileSync(bin))!).signature!;
    const theirs = execFileSync("codesign", ["-d", "--entitlements", "-", "--xml", bin], { stdio: ["ignore", "pipe", "ignore"] }).toString();
    expect(theirs).toContain("com.apple.security.inherit");
    expect(ours.entitlements).toEqual({ ...SANDBOX, "com.apple.security.inherit": true });
    expect(ours).toMatchObject({ identifier: "com.example.tool", adhoc: true, hardenedRuntime: true });
    const info = execFileSync("codesign", ["-dvv", bin], { stdio: ["ignore", "pipe", "pipe"], encoding: "utf8" });
    void info;
    rmSync(dir, { recursive: true, force: true });
  });
});

// ---------------------------------------------------------------- Xcode project fixtures

describe("macOS Xcode project fixtures", () => {
  it("sandboxed app passes (Mac App Store and outside the store)", () => {
    for (const mode of [undefined, "direct"] as const) {
      const [r] = scan(join(FIX, "macos-pass"), mode);
      expect(r!.facts).toMatchObject({ platform: "macos", inputKind: "xcode-project", bundleId: "com.example.notes", version: "1.4.0", distribution: mode ?? "app-store" });
      expect(r!.findings).toEqual([]);
    }
  });

  it("reads the sandbox and resource entitlements from Xcode build settings", () => {
    const [f] = parseInput(join(FIX, "macos-pass"));
    expect(f!.macos!.sandboxEnabled).toBe(true);
    const main = f!.macos!.code[0]!;
    expect(main.entitlements).toMatchObject({ "com.apple.security.network.client": true, "com.apple.security.files.user-selected.read-write": true, "com.apple.security.device.camera": true });
    expect(f!.macos!.code.map((c) => `${c.path}:${c.role}`)).toEqual(["Notes:main", "NotesSync:xpc-service"]);
  });

  it("Sparkle + no sandbox fails every Mac App Store rule it should", () => {
    const [r] = scan(join(FIX, "macos-fail"));
    const got = ids(r!);
    for (const want of ["MAC-SBX-001:blocker", "MAC-SBX-002:warning", "MAC-SELF-001:blocker", "MAC-CODE-001:warning", "MAC-UPD-001:blocker", "MAC-SIGN-001:warning", "MAC-LOGIN-001:warning", "MAC-META-001:warning"]) expect(got).toContain(want);
    expect(byRule(r!, "MAC-UPD-001")[0]).toMatchObject({ confidence: "certain" });
    expect(byRule(r!, "MAC-UPD-001")[0]!.evidence.some((e) => e.file?.endsWith("Package.resolved"))).toBe(true);
    const sbx = byRule(r!, "MAC-SBX-001");
    expect(sbx.map((f) => f.message).join("\n")).toMatch(/TrackerHelper/);
    expect(byRule(r!, "MAC-META-001").map((f) => f.message).join("\n")).toMatch(/Windows[\s\S]*1024×768/);
    // Apple platforms in a Mac listing are fine (2.3.10 names other platforms only).
    expect(byRule(scan(join(FIX, "macos-pass"))[0]!, "MAC-META-001")).toEqual([]);
    // No required-reason blockers on macOS.
    expect(got.some((g) => g.startsWith("IOS-PRIV-002"))).toBe(false);
    expect(r!.summary.verdict).toBe("RED");
  });

  it("points source findings at the line", () => {
    const [r] = scan(join(FIX, "macos-fail"));
    const self = byRule(r!, "MAC-SELF-001").find((f) => f.severity === "blocker")!;
    expect(self.evidence[0]).toMatchObject({ file: "Tracker/TrackerApp.swift", line: 9 });
  });

  it("outside the store: App Review rules stand down, hardened runtime is required", () => {
    const [r] = scan(join(FIX, "macos-fail"), "direct");
    const got = ids(r!);
    expect(got).toContain("MAC-DIST-001:blocker");
    for (const store of ["MAC-SBX-001", "MAC-UPD-001", "MAC-SELF-001", "MAC-META-001", "IOS-EXP-001"]) expect(got.some((g) => g.startsWith(store))).toBe(false);
    expect(r!.facts.notAudited.join(" ")).toMatch(/exported \.app/);
  });

  it(".shipcheck/config.json selects outside-the-store mode", () => {
    const dir = tmp();
    cpSync(join(FIX, "macos-fail"), dir, { recursive: true });
    mkdirSync(join(dir, ".shipcheck"));
    writeFileSync(join(dir, ".shipcheck", "config.json"), JSON.stringify({ macos: { distribution: "direct" } }));
    const [r] = scan(dir);
    expect(r!.facts.distribution).toBe("direct");
    rmSync(dir, { recursive: true, force: true });
  });

  it("sandbox entitlements are checked against what the code uses", () => {
    const [r] = scan(join(FIX, "macos-sandbox-fail"));
    const msgs = byRule(r!, "MAC-SBX-003").map((f) => f.message).join("\n");
    expect(msgs).toMatch(/uses camera, but the app has no com\.apple\.security\.device\.camera/);
    expect(msgs).toMatch(/entitled to Bluetooth/);
    expect(byRule(r!, "MAC-SBX-001")).toEqual([]);
  });

  it("--platform macos refuses an iOS-only project, and iOS projects still scan as iOS", () => {
    expect(() => parseInput(join(FIX, "ios-pass"), { platform: "macos" })).toThrow(/no macOS app target/);
    expect(parseInput(join(FIX, "ios-pass"))[0]!.platform).toBe("ios");
  });
});

// ---------------------------------------------------------------- built apps: folder, zip, pkg

describe("built macOS apps", () => {
  it("clean sandboxed .app folder passes the Mac App Store rules", () => {
    const [r] = scan(writeApp(STORE_APP));
    expect(r!.facts).toMatchObject({ platform: "macos", inputKind: "mac-app", distribution: "app-store", bundleId: "com.example.mac" });
    expect(r!.findings).toEqual([]);
  });

  it("Sparkle + no sandbox fails (folder, zip and pkg give the same answer)", () => {
    const folder = scan(writeApp(SPARKLE_APP), "app-store")[0]!;
    const zip = scan(writeZip(SPARKLE_APP), "app-store")[0]!;
    const pkg = scan(writePkg(SPARKLE_APP, { cert: "3rd Party Mac Developer Installer: Jane Doe (ABCDE12345)" }), "app-store")[0]!;
    for (const r of [folder, zip, pkg]) {
      const got = ids(r);
      expect(got).toContain("MAC-SBX-001:blocker");
      expect(got).toContain("MAC-UPD-001:blocker");
      expect(got).toContain("MAC-SBX-002:warning");
      const helpers = byRule(r, "MAC-SBX-001").map((f) => f.message).join("\n");
      expect(helpers).toMatch(/Sparkle\.framework\/Versions\/B\/XPCServices\/Installer\.xpc/);
      // Framework symlinks (Versions/Current) aren't scanned twice.
      expect(r.findings.flatMap((f) => f.evidence).some((e) => e.file?.includes("Versions/Current"))).toBe(false);
    }
    expect(byRule(folder, "MAC-UPD-001")[0]!.confidence).toBe("certain");
    expect(pkg.facts.inputKind).toBe("pkg");
  });

  it("the signing certificate picks the distribution when none is given", () => {
    expect(scan(writeApp(SPARKLE_APP))[0]!.facts.distribution).toBe("direct"); // Developer ID
    expect(scan(writeApp(STORE_APP))[0]!.facts.distribution).toBe("app-store"); // Apple Distribution
  });

  it("Developer ID app with hardened runtime, timestamps and a stapled ticket is ready to notarize", () => {
    const [r] = scan(writeApp(SPARKLE_APP));
    expect(r!.findings.filter((f) => f.ruleId.startsWith("MAC-DIST") || f.ruleId === "MAC-SIGN-001")).toEqual([]);
  });

  it("outside the store: flags no hardened runtime, wrong certificate, no timestamp, get-task-allow, old SDK, unstapled", () => {
    const bad: AppSpec = {
      stapled: false,
      main: { teamId: "ABCDE12345", authority: DIST, timestamp: false, entitlements: { "com.apple.security.get-task-allow": true }, strings: ["AVCaptureDeviceInput"] },
      plist: { NSCameraUsageDescription: "Scan receipts with the camera to add expenses." },
      frameworks: [{ name: "Old", spec: { teamId: "ABCDE12345", authority: DEV_ID, timestamp: false, sdk: [10, 8] } }],
    };
    const [r] = scan(writeApp(bad), "direct");
    const got = ids(r!);
    expect(got).toContain("MAC-DIST-001:blocker");
    expect(got).toContain("MAC-DIST-002:blocker");
    expect(got).toContain("MAC-DIST-003:blocker");
    expect(got).toContain("MAC-DIST-003:info");
    const all = r!.findings.map((f) => f.message).join("\n");
    expect(all).toMatch(/Apple Distribution/);
    expect(all).toMatch(/no secure timestamp/);
    expect(all).toMatch(/get-task-allow/);
    expect(all).toMatch(/SDK 10\.8/);
    // Store-only rules stay quiet.
    expect(got.some((g) => g.startsWith("MAC-SBX"))).toBe(false);
  });

  it("hardened runtime needs resource entitlements for what the app uses (outside the store)", () => {
    const app: AppSpec = {
      main: { teamId: "ABCDE12345", authority: DEV_ID, timestamp: true, flags: RUNTIME, entitlements: {}, strings: ["AVCaptureDeviceInput"] },
      plist: { NSCameraUsageDescription: "Scan receipts with the camera to add expenses." },
    };
    const [r] = scan(writeApp(app));
    expect(byRule(r!, "MAC-DIST-001").map((f) => f.message).join()).toMatch(/com\.apple\.security\.device\.camera/);
  });

  it("flags unsigned code and code signed by another team", () => {
    const app: AppSpec = {
      ...STORE_APP,
      frameworks: [{ name: "Vendor", spec: { teamId: "ZZZZZ99999", authority: "Apple Distribution: Vendor Ltd (ZZZZZ99999)" } }, { name: "Raw", spec: { unsigned: true } }],
    };
    const [r] = scan(writeApp(app));
    const msgs = byRule(r!, "MAC-SIGN-001").map((f) => `${f.severity}:${f.message}`).join("\n");
    expect(msgs).toMatch(/blocker:.*code-signed.*Raw\.framework/);
    expect(msgs).toMatch(/blocker:.*ZZZZZ99999/);
  });

  it("bundled kext, installer, privileged helper and unapproved login item are caught", () => {
    const app: AppSpec = {
      ...STORE_APP,
      plist: { SMPrivilegedExecutables: { "com.example.helper": "anchor apple" } },
      files: { "Resources/Driver.kext/Contents/Info.plist": plistDict({}), "Resources/Extras.pkg": "xar!", "Library/LaunchServices/com.example.helper": "x" },
      loginItems: [{ name: "Launcher", spec: { teamId: "ABCDE12345", authority: DIST, entitlements: SANDBOX, strings: ["_SMLoginItemSetEnabled"] } }],
    };
    const [r] = scan(writeApp(app));
    const self = byRule(r!, "MAC-SELF-001").map((f) => f.message).join("\n");
    expect(self).toMatch(/kernel extension/);
    expect(self).toMatch(/installer package/);
    expect(self).toMatch(/privileged helper/);
    const login = byRule(r!, "MAC-LOGIN-001").map((f) => `${f.severity}:${f.message}`).join("\n");
    expect(login).toMatch(/info:.*SMLoginItemSetEnabled/);
    expect(login).toMatch(/warning:.*consent/);
  });

  it("login item with a user-facing toggle passes", () => {
    const app: AppSpec = { ...STORE_APP, main: { ...STORE_APP.main, strings: ["NSURLSessionDataTask", "SMAppService", "Launch at login"] } };
    expect(byRule(scan(writeApp(app))[0]!, "MAC-LOGIN-001")).toEqual([]);
  });

  it("sandboxed binary that uses the network without network.client is warned", () => {
    const app: AppSpec = { ...STORE_APP, main: { ...STORE_APP.main, entitlements: SANDBOX } };
    expect(byRule(scan(writeApp(app))[0]!, "MAC-SBX-003")[0]!.message).toMatch(/outgoing network connections/);
  });

  it("shared Apple rules run on the bundle: purpose strings, privacy manifest location, frameworks", () => {
    const app: AppSpec = { ...STORE_APP, main: { ...STORE_APP.main, strings: ["NSURLSessionDataTask", "AVCaptureDeviceInput", "evaluatePolicy:localizedReason:reply:"] }, files: {} };
    const [f] = parseInput(writeApp(app));
    expect(f!.ios!.privacyManifests.map((m) => m.owner)).toContain("app");
    expect(f!.ios!.linkedSdks.map((s) => s.name)).toContain("PlotKit");
    const r = runRules(f!, { now: NOW });
    const perm = byRule(r, "IOS-PERM-001").map((x) => x.message).join("\n");
    expect(perm).toMatch(/Camera/);
    expect(perm).not.toMatch(/Face ID/); // iOS-only purpose string
    expect(byRule(r, "IOS-PRIV-001")).toEqual([]);
  });

  it("evidence never contains absolute paths (the web server scans in a temp folder)", () => {
    for (const r of [scan(writeApp(SPARKLE_APP), "app-store")[0]!, scan(writeZip(SPARKLE_APP), "direct")[0]!, scan(writePkg({ ...SPARKLE_APP, stapled: false }), "direct")[0]!]) {
      for (const e of r.findings.flatMap((f) => f.evidence)) expect(e.file ?? "").not.toMatch(/^\//);
    }
    expect(scan(writePkg({ ...SPARKLE_APP, stapled: false }), "direct")[0]!.findings.map((f) => f.ruleId)).toContain("MAC-DIST-002");
  });

  it(".pkg: installer signature is checked for the chosen distribution", () => {
    const store = scan(writePkg(STORE_APP, { cert: "Developer ID Installer: Jane Doe (ABCDE12345)" }), "app-store")[0]!;
    expect(byRule(store, "MAC-SIGN-001").map((f) => f.message).join()).toMatch(/Mac Installer Distribution/);
    const unsigned = scan(writePkg(SPARKLE_APP))[0]!; // Developer ID app inside → direct
    expect(byRule(unsigned, "MAC-DIST-002").map((f) => f.message).join()).toMatch(/installer package isn't signed/);
    const good = scan(writePkg(SPARKLE_APP, { cert: "Developer ID Installer: Jane Doe (ABCDE12345)", timestamp: true }))[0]!;
    expect(byRule(good, "MAC-DIST-002")).toEqual([]);
  });

  it("a .zip with no app in it gets a plain-English error", () => {
    const p = join(tmp(), "x.zip");
    writeFileSync(p, buildZip([{ name: "readme.txt", data: "hi" }]));
    expect(() => parseInput(p)).toThrow(/No macOS app was found/);
  });

  it("reports: markdown names the distribution, SARIF has no repo locations for built apps", () => {
    const [r] = scan(writeApp(SPARKLE_APP), "app-store");
    expect(toMarkdown([r!])).toMatch(/macOS · Mac App Store/);
    const sarif = toSarif([r!]) as { runs: { results: { locations: unknown[] }[] }[] };
    expect(sarif.runs[0]!.results.every((x) => x.locations.length === 0)).toBe(true);
  });
});

describe("Electron and Mac Catalyst", () => {
  it("searches an Electron app's own JavaScript in app.asar and reads its npm dependencies", () => {
    const app: AppSpec = {
      ...STORE_APP,
      frameworks: [{ name: "Electron Framework", spec: { teamId: "ABCDE12345", authority: DIST } }],
      files: {
        "Resources/app.asar": buildAsar({
          "package.json": JSON.stringify({ name: "notes", dependencies: { "electron-updater": "6.3.0", openai: "4.0.0" } }),
          "dist/main.js": "const { app } = require('electron');\nconst cp = require('child_process');\ncp.execFile('/bin/bash', ['-c', script]);\napp.setLoginItemSettings({ openAtLogin: true });\n",
          "node_modules/left-pad/index.js": "module.exports = () => require('child_process').spawn('/bin/sh')",
          "node_modules/left-pad/package.json": "{}",
        }),
      },
    };
    const [f] = parseInput(writeApp(app), { distribution: "app-store" });
    expect(f!.framework).toBe("unknown");
    expect(f!.signals!.searched).toContain("Electron JavaScript (app.asar)");
    expect(f!.ios!.linkedSdks.map((s) => s.name)).toEqual(expect.arrayContaining(["electron-updater", "openai", "left-pad"]));
    const r = runRules(f!, { now: NOW });
    expect(byRule(r, "MAC-UPD-001")[0]!.message).toMatch(/Squirrel/);
    const exec = byRule(r, "MAC-CODE-001")[0]!;
    expect(exec.evidence.some((e) => e.file?.endsWith("app.asar:dist/main.js"))).toBe(true);
    // node_modules code isn't the app's own: it isn't searched.
    expect(exec.evidence.some((e) => e.file?.includes("node_modules"))).toBe(false);
    expect(byRule(r, "MAC-LOGIN-001").map((x) => x.message).join()).toMatch(/consent/);
  });

  it("an iPad app with Mac Catalyst gets an iOS and a macOS report, using the [sdk=macosx*] entitlements", () => {
    const reports = scan(join(FIX, "ios-catalyst"));
    expect(reports.map((r) => r.facts.platform)).toEqual(["ios", "macos"]);
    for (const r of reports) expect(r.findings).toEqual([]); // iOS purpose-string keys are right for Catalyst
    const dir = tmp();
    cpSync(join(FIX, "ios-catalyst"), dir, { recursive: true });
    const pbx = join(dir, "FieldNotes.xcodeproj", "project.pbxproj");
    writeFileSync(pbx, readFileSync(pbx, "utf8").replace(/^.*CODE_SIGN_ENTITLEMENTS\[sdk=macosx\*\].*\n/m, ""));
    const mac = scan(dir).find((r) => r.facts.platform === "macos")!;
    expect(byRule(mac, "MAC-SBX-001")[0]!.severity).toBe("blocker");
    rmSync(dir, { recursive: true, force: true });
  });
});
