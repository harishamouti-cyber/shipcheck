import { afterAll, describe, expect, it } from "vitest";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { deflateSync } from "node:zlib";
import { parseInput, runRules, toJunit, type ScanReport } from "../src/index.js";
import { buildZip } from "./builders.js";

/** Upload-validation and security rules: each fires on the real problem and stays silent otherwise. */
const FIX = join(__dirname, "..", "..", "..", "fixtures");
const NOW = new Date("2026-11-25T00:00:00Z");
const tmp = mkdtempSync(join(tmpdir(), "okayed-p11-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
const plist = (body: string) => `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict>${body}</dict></plist>`;
const arr = (...o: string[]) => `<array>${o.map((x) => `<string>UIInterfaceOrientation${x}</string>`).join("")}</array>`;
const ALL4 = arr("Portrait", "PortraitUpsideDown", "LandscapeLeft", "LandscapeRight");
let n = 0;
const scanFile = (ext: string, entries: { name: string; data: string | Buffer }[]) => {
  const p = join(tmp, `a${n++}.${ext}`);
  writeFileSync(p, buildZip(entries));
  return runRules(parseInput(p)[0]!, { now: NOW });
};
const ids = (r: ScanReport, id: string) => r.findings.filter((f) => f.ruleId === id);

describe("IPA upload checks", () => {
  const ipa = (extra: string, files: { name: string; data: string | Buffer }[] = [], bin: Buffer = Buffer.from("x")) =>
    scanFile("ipa", [
      { name: "Payload/D.app/Info.plist", data: plist(`<key>CFBundleIdentifier</key><string>com.example.d</string><key>CFBundleExecutable</key><string>D</string>${extra}`) },
      { name: "Payload/D.app/D", data: bin },
      ...files,
    ]);
  const GOOD = `<key>CFBundleShortVersionString</key><string>2.1</string><key>UIDeviceFamily</key><array><integer>1</integer><integer>2</integer></array><key>UILaunchScreen</key><dict/><key>CFBundleIconName</key><string>AppIcon</string><key>UISupportedInterfaceOrientations</key>${arr("Portrait")}<key>UISupportedInterfaceOrientations~ipad</key>${ALL4}`;

  it("passes a complete Info.plist", () => expect(ids(ipa(GOOD), "IOS-PLIST-001")).toEqual([]));
  it("finds a bad version, no launch screen, missing iPad orientations and no icon name", () => {
    const r = ids(ipa(`<key>CFBundleShortVersionString</key><string>2.1-beta</string><key>UIDeviceFamily</key><array><integer>1</integer><integer>2</integer></array><key>UISupportedInterfaceOrientations</key>${arr("Portrait")}`), "IOS-PLIST-001");
    expect(r.map((f) => f.message.match(/ITMS-\d+/)![0]).sort()).toEqual(["ITMS-90060", "ITMS-90474", "ITMS-90475", "ITMS-90713"]);
    expect(r.every((f) => f.severity === "blocker" && f.confidence === "certain")).toBe(true);
  });
  it("accepts a full-screen iPad app and an iPhone-only portrait app", () => {
    const full = GOOD.replace(ALL4, arr("LandscapeLeft")) + "<key>UIRequiresFullScreen</key><true/>";
    expect(ids(ipa(full), "IOS-PLIST-001")).toEqual([]);
    const phone = GOOD.replace("<integer>1</integer><integer>2</integer>", "<integer>1</integer>").replace(`<key>UISupportedInterfaceOrientations~ipad</key>${ALL4}`, "");
    expect(ids(ipa(phone), "IOS-PLIST-001")).toEqual([]);
  });
  it("finds simulator code inside a framework", () => {
    const fat = Buffer.alloc(64);
    fat.writeUInt32BE(0xcafebabe, 0);
    fat.writeUInt32BE(2, 4);
    fat.writeUInt32BE(0x0100000c, 8);
    fat.writeUInt32BE(0x01000007, 28);
    const r = ids(ipa(GOOD, [{ name: "Payload/D.app/Frameworks/Ads.framework/Ads", data: fat }]), "IOS-BUILD-001");
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ severity: "blocker", confidence: "certain" });
    expect(r[0]!.evidence[0]!.detail).toBe("contains x86_64");
  });
  it("only warns that a development or ad hoc build isn't the store file; a store profile is fine", () => {
    const profile = (body: string) => [{ name: "Payload/D.app/embedded.mobileprovision", data: Buffer.concat([Buffer.from([0x30, 0x82]), Buffer.from(plist(body)), Buffer.from([0, 1, 2])]) }];
    const ent = (v: string) => `<key>Entitlements</key><dict><key>get-task-allow</key><${v}/></dict>`;
    expect(ids(ipa(GOOD, profile(ent("true"))), "IOS-BUILD-001").map((f) => [f.severity, /development build/.test(f.message)])).toEqual([["warning", true]]);
    expect(ids(ipa(GOOD, profile(`${ent("false")}<key>ProvisionedDevices</key><array><string>a</string></array>`)), "IOS-BUILD-001")[0]!.message).toMatch(/ad hoc/);
    expect(ids(ipa(GOOD, profile(ent("false"))), "IOS-BUILD-001")).toEqual([]);
  });
  it("finds UIWebView as a class reference, not as part of another word", () => {
    expect(ids(ipa(GOOD, [], Buffer.from("\0_OBJC_CLASS_$_UIWebView\0")), "IOS-WEB-001")).toHaveLength(1);
    expect(ids(ipa(GOOD, [], Buffer.from("\0_OBJC_CLASS_$_UIWebViewThing\0migrated from UIWebView\0_OBJC_CLASS_$_WKWebView\0")), "IOS-WEB-001")).toEqual([]);
  });
});

describe("App Store icon", () => {
  /** A real w×w PNG (RGB, or RGBA with the given alpha in every pixel), using the "up" filter. */
  const png = (w: number, color: 2 | 6, alpha = 255) => {
    const bpp = color === 6 ? 4 : 3;
    const raw = Buffer.alloc((w * bpp + 1) * w);
    for (let y = 0; y < w; y++) {
      const at = y * (w * bpp + 1);
      raw[at] = y ? 2 : 0; // rows after the first repeat the row above
      if (!y) for (let x = 0; x < w; x++) raw.fill(40, at + 1 + x * bpp, at + 4 + x * bpp), bpp === 4 && (raw[at + 4 + x * bpp] = alpha);
    }
    const chunk = (type: string, data: Buffer) => {
      const b = Buffer.alloc(12 + data.length);
      b.writeUInt32BE(data.length, 0);
      b.write(type, 4, "latin1");
      data.copy(b, 8);
      return b;
    };
    const head = Buffer.alloc(13);
    head.writeUInt32BE(w, 0);
    head.writeUInt32BE(w, 4);
    head[8] = 8;
    head[9] = color;
    return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
  };
  const withIcon = (images: object[], file?: Buffer) => {
    const dir = join(tmp, `icon${n++}`);
    cpSync(join(FIX, "ios-pass"), dir, { recursive: true });
    const set = join(dir, "Demo", "Assets.xcassets", "AppIcon.appiconset");
    mkdirSync(set, { recursive: true });
    writeFileSync(join(set, "Contents.json"), JSON.stringify({ images }));
    if (file) writeFileSync(join(set, "icon.png"), file);
    return ids(runRules(parseInput(dir)[0]!, { now: NOW }), "IOS-ICON-001");
  };
  const slot = { idiom: "universal", platform: "ios", size: "1024x1024", filename: "icon.png" };
  it("accepts an opaque 1024 icon and ignores transparent dark and tinted variants", () => {
    expect(withIcon([slot, { ...slot, filename: "dark.png", appearances: [{}] }], png(1024, 2))).toEqual([]);
  });
  it("finds transparency, a wrong size and an empty slot", () => {
    expect(withIcon([slot], png(1024, 6, 128))[0]!.message).toMatch(/ITMS-90717/);
    expect(withIcon([slot], png(1024, 6, 255))).toEqual([]); // an opaque alpha channel (NetNewsWire ships one)
    expect(withIcon([slot], png(512, 2))[0]!.message).toMatch(/512×512/);
    expect(withIcon([{ ...slot, filename: undefined }])[0]!.message).toMatch(/ITMS-90704/);
  });
  it("stays silent when the image isn't in the repo", () => expect(withIcon([slot])).toEqual([]));
});

describe("reading real-world project layouts", () => {
  const dir = (name: string, files: Record<string, string>) => {
    const d = join(tmp, name);
    for (const [p, t] of Object.entries(files)) {
      mkdirSync(dirname(join(d, p)), { recursive: true });
      writeFileSync(join(d, p), t);
    }
    return d;
  };
  it("reads targetSdk from the project's own Gradle plugin, and never scans the plugin itself (Thunderbird style)", () => {
    const d = dir("conv", {
      "settings.gradle.kts": 'include(":app-mail")',
      "build-plugin/build.gradle.kts": "dependencies { implementation(plugin(libs.plugins.android.application)) }",
      "build-plugin/src/main/kotlin/Config.kt": "object Config { const val sdkTarget = 34 }",
      "build-plugin/src/main/kotlin/mail.app.gradle.kts": "android { defaultConfig { targetSdk = Config.sdkTarget } }",
      "build-plugin/src/main/kotlin/BaselineProfilePlugin.kt": "targetSdk = 21",
      "app-mail/build.gradle.kts": 'plugins { id(Plugins.App.android) }\nandroid {\n  defaultConfig {\n    applicationId = "com.example.mail"\n  }\n}',
      "app-mail/src/main/AndroidManifest.xml": '<manifest xmlns:android="http://schemas.android.com/apk/res/android"><application/></manifest>',
      "app-mail/src/main/java/A.kt": "class A",
    });
    const all = parseInput(d);
    expect(all.map((f) => [f.bundleId, f.android!.targetSdk])).toEqual([["com.example.mail", 34]]);
    const r = runRules(all[0]!, { now: NOW });
    expect(ids(r, "AND-SDK-001")[0]!.evidence[0]!.file).toBe("build-plugin/src/main/kotlin/mail.app.gradle.kts");
    expect(ids(r, "SCAN-001")).toEqual([]);
  });
  it("finds the app in a monorepo, and asks when there are several", () => {
    const d = join(tmp, "mono");
    cpSync(join(FIX, "ios-pass"), join(d, "apps", "mobile"), { recursive: true });
    writeFileSync(join(d, "README.md"), "x");
    expect(parseInput(d)[0]!.root).toBe(join(d, "apps", "mobile"));
    cpSync(join(FIX, "android-pass"), join(d, "apps", "droid"), { recursive: true });
    expect(() => parseInput(d)).toThrow(/Found 2 apps.*apps\/droid, .*apps\/mobile/);
  });
  it("says to generate the project first (XcodeGen, Tuist)", () => {
    expect(() => parseInput(dir("gen", { "project.yml": "name: A\n" }))).toThrow(/xcodegen generate/);
    expect(() => parseInput(dir("tuist", { "Project.swift": "import ProjectDescription" }))).toThrow(/tuist generate/);
  });
  it("never passes an Expo app whose config is code (Bluesky style)", () => {
    const d = dir("expo", { "package.json": '{"dependencies":{"expo":"55.0.0","react-native":"0.83.0"}}', "app.config.js": "module.exports = () => ({})", "src/App.tsx": "export const a = 1" });
    for (const f of parseInput(d)) {
      const r = runRules(f, { now: NOW });
      expect(ids(r, "SCAN-001")[0]!.message).toMatch(/app\.config\.js/);
      expect(r.summary.verdict).not.toBe("GREEN");
    }
  });
  it("accepts a purpose string that says what the access is for (Wikipedia)", () => {
    const d = join(tmp, "purpose");
    cpSync(join(FIX, "ios-pass"), d, { recursive: true });
    const [f] = parseInput(d);
    f!.ios!.infoPlist.NSLocationWhenInUseUsageDescription = "Get article recommendations based on your location";
    expect(ids(runRules(f!, { now: NOW }), "IOS-PERM-002")).toEqual([]);
  });
});

describe("project checks limited to one SDK", () => {
  it("reads INFOPLIST_KEY settings written for iphoneos only (Ice Cubes style)", () => {
    const dir = join(tmp, "cond");
    cpSync(join(FIX, "ios-generated"), dir, { recursive: true });
    const [f] = parseInput(dir);
    expect(ids(runRules(f!, { now: NOW }), "IOS-PLIST-001")).toEqual([]);
  });
});

describe("Android upload checks", () => {
  const project = (manifest: string) => {
    const dir = join(tmp, `and${n++}`);
    cpSync(join(FIX, "android-pass"), dir, { recursive: true });
    const p = join(dir, "app/src/main/AndroidManifest.xml");
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, `<manifest xmlns:android="http://schemas.android.com/apk/res/android" xmlns:tools="http://schemas.android.com/tools">${manifest}</manifest>`);
    return runRules(parseInput(dir)[0]!, { now: NOW });
  };
  const launcher = (attrs: string) => `<activity android:name=".Main" ${attrs}><intent-filter><action android:name="android.intent.action.MAIN"/></intent-filter></activity>`;
  it("finds a missing android:exported and a debuggable release", () => {
    const r = ids(project(`<application android:debuggable="true">${launcher("")}<service android:name=".S"/></application>`), "AND-MAN-001");
    expect(r.map((f) => f.severity)).toEqual(["blocker", "blocker"]);
    expect(r[0]!.message).toContain("Main");
  });
  it("accepts exported components, components without filters, and removed ones", () => {
    expect(ids(project(`<application>${launcher('android:exported="true"')}<service android:name=".S"/><receiver android:name="x.Y" tools:node="remove"><intent-filter/></receiver></application>`), "AND-MAN-001")).toEqual([]);
  });
  it("asks for the accessibility and VPN declarations", () => {
    const r = ids(project(`<application><service android:name=".Acc" android:exported="true" android:permission="android.permission.BIND_ACCESSIBILITY_SERVICE"/><service android:name=".Vpn" android:exported="true" android:permission="android.permission.BIND_VPN_SERVICE"/></application>`), "AND-PERM-001");
    expect(r.map((f) => f.message.split(" ")[0])).toEqual(["Acc", "Vpn"]);
  });
});

describe("secret keys", () => {
  // Built at run time so no secret-looking text is committed.
  const key = ["sk", "live", "4eC39HqLyjWDarjtT1zdp7dcABCD"].join("_");
  const jwt = (role: string) => [{ alg: "HS256", typ: "JWT" }, { iss: "supabase", role, ref: "abcdefghijklmnop" }].map((x) => Buffer.from(JSON.stringify(x)).toString("base64url")).join(".") + "." + "A".repeat(43);
  const project = (code: string, file = "Demo/Api.swift") => {
    const dir = join(tmp, `sec${n++}`);
    cpSync(join(FIX, "ios-pass"), dir, { recursive: true });
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), code);
    return ids(runRules(parseInput(dir)[0]!, { now: NOW }), "SEC-001");
  };
  it("finds a live Stripe key and never prints it", () => {
    const r = project(`let k = "${key}"\n`);
    expect(r).toHaveLength(1);
    expect(r[0]!.message).toContain("Stripe secret key");
    expect(r[0]!.evidence[0]).toMatchObject({ file: "Demo/Api.swift", line: 1 });
    expect(JSON.stringify(r)).not.toContain(key.slice(8));
  });
  it("tells Supabase's private key from its public one", () => {
    expect(project(`let k = "${jwt("service_role")}"`)).toHaveLength(1);
    expect(project(`let k = "${jwt("anon")}"`)).toEqual([]);
  });
  it("ignores publishable keys, comments and test folders", () => {
    expect(project(`let a = "pk_live_4eC39HqLyjWDarjtT1zdp7dc"\nlet g = "AIzaSyA1234567890abcdefghijklmnopqrstuv"\n// ${key}\n`)).toEqual([]);
    expect(project(`let k = "${key}"`, "DemoTests/ApiTests.swift")).toEqual([]);
  });
});

it("writes JUnit XML that escapes text and counts failures", () => {
  const reports = parseInput(join(FIX, "ios-fail")).map((f) => runRules(f, { now: NOW }));
  const xml = toJunit(reports);
  const failures = reports[0]!.findings.filter((f) => f.severity !== "info").length;
  expect(xml).toContain(`failures="${failures}"`);
  expect(xml.match(/<failure /g)).toHaveLength(failures);
  expect(xml).not.toMatch(/&(?!amp;|lt;|gt;|quot;)/);
});
