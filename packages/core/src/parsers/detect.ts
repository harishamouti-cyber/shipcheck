import { readdirSync, statSync } from "node:fs";
import { attachDeclarationFiles } from "../declarations/load.js";
import { join, relative, resolve } from "node:path";
import type { AppFacts, Framework, MacDistribution, Platform } from "../types.js";
import { dirname } from "node:path";
import { ZipArchive } from "../util/zip.js";
import { DirBundleFS, ZipBundleFS } from "../util/bundle-fs.js";
import { findAppBundles, parseMacApp } from "./mac-app.js";
import { parsePkg } from "./mac-pkg.js";
import { readDistributionConfig } from "./mac-common.js";
import { xcodePlatforms } from "./mac-project.js";
import { exists, readText, VENDOR_DIRS } from "../util/fs.js";
import { parseIosProject } from "./ios-project.js";
import { parseAndroidProject, findAppModules } from "./android-project.js";
import { parseIpa } from "./ipa.js";
import { parseApk } from "./apk.js";
import { parseAab } from "./aab.js";
import { parseExpoProject, readExpoConfig } from "./expo-config.js";

export type DetectOptions = {
  platform?: Platform;
  /** macOS: "direct" checks Developer ID signing and notarization instead of Mac App Store rules. */
  distribution?: MacDistribution;
};

/**
 * Work out what `input` is and parse it. A cross-platform repo (Flutter / React Native)
 * yields two AppFacts: one for ios/ and one for android/.
 */
export function parseInput(input: string, opts: DetectOptions = {}): AppFacts[] {
  const path = resolve(input);
  if (!exists(path)) throw new Error(`Path not found: ${input}`);
  const st = statSync(path);

  const lower = path.toLowerCase();
  const distribution = opts.distribution ?? readDistributionConfig(st.isFile() ? dirname(path) : path);
  if (st.isFile()) {
    if (lower.endsWith(".ipa")) return [parseIpa(path)];
    if (lower.endsWith(".apk")) return [parseApk(path)];
    if (lower.endsWith(".aab")) return [parseAab(path)];
    if (lower.endsWith(".pkg")) return parsePkg(path, { distribution });
    if (lower.endsWith(".zip")) return [parseZip(path, distribution)];
    throw new Error(`Unsupported file type: ${input}. Pass a project folder, .ipa, .apk, .aab, a macOS .app (or .zip of one) or .pkg.`);
  }
  // A built Mac app is a folder: Name.app/Contents/Info.plist.
  if (/\.app\/?$/.test(lower) && exists(join(path, "Contents", "Info.plist"))) {
    const fs = new DirBundleFS(dirname(path), path);
    return [parseMacApp(fs, findAppBundles(fs)[0] ?? path.split("/").pop()!, { root: path, inputKind: "mac-app", distribution })];
  }

  // A monorepo keeps its app in a subfolder (mobile/, apps/ios…). One candidate: scan it. Several: ask which.
  if (!findIosDir(path) && !findAndroidDir(path) && detectFramework(path) === "native" && !exists(join(path, "project.yml"))) {
    const apps = findApps(path);
    if (apps.length === 1) return parseInput(apps[0]!, opts);
    if (apps.length > 1) throw new Error(`Found ${apps.length} apps in ${input}. Pass the one to scan: ${apps.slice(0, 8).map((a) => join(input, relative(path, a))).join(", ")}${apps.length > 8 ? ", …" : ""}`);
  }

  const framework = detectFramework(path);
  const results: AppFacts[] = [];
  const wantIos = !opts.platform || opts.platform === "ios";
  const wantMac = !opts.platform || opts.platform === "macos";
  const wantAndroid = !opts.platform || opts.platform === "android";

  const iosDir = findIosDir(path);
  if (iosDir && (wantIos || wantMac)) {
    const pbx = findPbx(iosDir);
    const platforms = pbx ? xcodePlatforms(pbx, iosDir) : ["ios" as const];
    for (const p of platforms) {
      if ((p === "ios" && wantIos) || (p === "macos" && wantMac)) results.push(parseIosProject(path, iosDir, framework, { as: p, distribution }));
    }
    // --platform macos on a project that only builds for iOS: say so instead of scanning nothing.
    if (!results.length && opts.platform === "macos") throw new Error(`The Xcode project in ${input} has no macOS app target.`);
  }
  // Flutter / React Native macOS: the Mac runner lives in macos/.
  const macDir = framework !== "native" ? [join(path, "macos"), join(path, "macOS")].find(hasXcodeproj) : undefined;
  if (wantMac && macDir && macDir !== iosDir) results.push(parseIosProject(path, macDir, framework, { as: "macos", distribution }));

  const androidDir = findAndroidDir(path);
  if (wantAndroid && androidDir) {
    for (const mod of findAppModules(androidDir)) results.push(parseAndroidProject(path, androidDir, framework, mod));
  }

  // Expo managed project: no native folders yet, so read app.json instead.
  if (framework === "expo" && !iosDir && !androidDir) {
    results.push(...parseExpoProject(path, { ios: wantIos, android: wantAndroid }));
  }

  for (const f of results) attachDeclarationFiles(f, path);

  if (!results.length) {
    if (framework === "expo") {
      throw new Error("This looks like an Expo project, but no app.json was found. Add app.json, run `npx expo prebuild`, or scan the built .ipa/.aab.");
    }
    if (exists(join(path, "project.yml")) || list(path).some((n) => /^project.*\.ya?ml$/.test(n)) || exists(join(path, "Project.swift"))) {
      const tuist = exists(join(path, "Project.swift"));
      throw new Error(`This project makes its .xcodeproj with ${tuist ? "Tuist" : "XcodeGen"}. Run \`${tuist ? "tuist generate --no-open" : "xcodegen generate"}\` first, then scan again (in CI, add it as a step before Okayed).`);
    }
    throw new Error(`No iOS/macOS (.xcodeproj) or Android (com.android.application) project found in ${input}.`);
  }
  return results;
}

/**
 * Which framework a project folder uses. Flutter: pubspec.yaml that depends on the Flutter SDK.
 * Expo: an `expo` dependency, or app.json with an "expo" key. React Native: a `react-native` dependency.
 */
export function detectFramework(dir: string): Framework {
  const pubspec = readText(join(dir, "pubspec.yaml"));
  if (pubspec && /^\s+sdk:\s*flutter\b/m.test(pubspec)) return "flutter";
  const pkgText = readText(join(dir, "package.json"));
  let deps: Record<string, string> = {};
  if (pkgText) {
    try {
      const pkg = JSON.parse(pkgText) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
      deps = { ...pkg.devDependencies, ...pkg.dependencies };
    } catch {
      /* fall back to text checks */
      if (/"expo"\s*:/.test(pkgText)) return "expo";
      if (/"react-native"\s*:/.test(pkgText)) return "react-native";
    }
  }
  if (deps.expo) return "expo";
  const appJson = readText(join(dir, "app.json"));
  if (appJson && /^\s*\{\s*"expo"\s*:/.test(appJson) && (deps["react-native"] || readExpoConfig(dir))) return "expo";
  if (deps["react-native"]) return "react-native";
  if (pubspec) return "flutter";
  return "native";
}

/** App folders below a repository root that isn't an app itself, up to three levels down. */
function findApps(root: string): string[] {
  const found: string[] = [];
  let level = [root];
  for (let depth = 0; depth < 3 && level.length; depth++) {
    const next: string[] = [];
    for (const dir of level) {
      for (const name of list(dir).sort()) {
        if (name.startsWith(".") || VENDOR_DIRS.has(name) || /^(?:examples?|samples?|demos?|tests?|e2e|docs?|fixtures?|templates?|third[_-]?party)$/i.test(name)) continue;
        const d = join(dir, name);
        if (!isDir(d)) continue;
        // Only folders that are an app themselves: hasXcodeproj directly, an Android build, or a cross-platform project.
        const fw = detectFramework(d);
        if (fw !== "native" ? findIosDir(d) || findAndroidDir(d) || (fw === "expo" && readExpoConfig(d)) : hasXcodeproj(d) || findAndroidDir(d)) found.push(d);
        else next.push(d);
      }
    }
    if (found.length) return found;
    level = next.slice(0, 400);
  }
  return found;
}

function findIosDir(root: string): string | undefined {
  for (const dir of [root, join(root, "ios"), join(root, "iOS")]) {
    if (hasXcodeproj(dir)) return dir;
  }
  // One level down (e.g. repo/App/App.xcodeproj)
  for (const name of list(root)) {
    const d = join(root, name);
    if (!name.startsWith(".") && name !== "node_modules" && name !== "Pods" && isDir(d) && hasXcodeproj(d)) return d;
  }
  return undefined;
}

function findPbx(dir: string): string | undefined {
  for (const n of list(dir)) if (n.endsWith(".xcodeproj") && n !== "Pods.xcodeproj") {
    const t = readText(join(dir, n, "project.pbxproj"));
    if (t) return t;
  }
  return undefined;
}

/** A .zip holding a macOS .app (Finder "Compress", or `ditto -c -k --keepParent`), or an .ipa renamed to .zip. */
export function parseZip(path: string, distribution?: MacDistribution, zip = ZipArchive.fromFile(path)): AppFacts {
  const fs = new ZipBundleFS(zip);
  const app = findAppBundles(fs)[0];
  if (app) return parseMacApp(fs, app, { root: path, inputKind: "mac-app", distribution });
  if (zip.entries.some((e) => /^Payload\/[^/]+\.app\/Info\.plist$/.test(e.name))) return parseIpa(path, zip);
  throw new Error("No macOS app was found in this .zip. Zip the .app itself (right-click > Compress).");
}

function hasXcodeproj(dir: string): boolean {
  return list(dir).some((n) => n.endsWith(".xcodeproj") && n !== "Pods.xcodeproj");
}

function findAndroidDir(root: string): string | undefined {
  for (const dir of [root, join(root, "android")]) {
    if ((exists(join(dir, "settings.gradle")) || exists(join(dir, "settings.gradle.kts")) || exists(join(dir, "build.gradle")) || exists(join(dir, "build.gradle.kts"))) && findAppModules(dir).length) {
      return dir;
    }
  }
  return undefined;
}

function list(d: string): string[] {
  try {
    return readdirSync(d);
  } catch {
    return [];
  }
}
function isDir(p: string): boolean {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
}
