import { readdirSync, statSync } from "node:fs";
import { attachDeclarationFiles } from "../declarations/load.js";
import { join, resolve } from "node:path";
import type { AppFacts, Framework, Platform } from "../types.js";
import { exists, readText } from "../util/fs.js";
import { parseIosProject } from "./ios-project.js";
import { parseAndroidProject, findAppModules } from "./android-project.js";
import { parseIpa } from "./ipa.js";
import { parseApk } from "./apk.js";
import { parseAab } from "./aab.js";
import { parseExpoProject, readExpoConfig } from "./expo-config.js";

export type DetectOptions = { platform?: Platform };

/**
 * Work out what `input` is and parse it. A cross-platform repo (Flutter / React Native)
 * yields two AppFacts: one for ios/ and one for android/.
 */
export function parseInput(input: string, opts: DetectOptions = {}): AppFacts[] {
  const path = resolve(input);
  if (!exists(path)) throw new Error(`Path not found: ${input}`);
  const st = statSync(path);

  if (st.isFile()) {
    const lower = path.toLowerCase();
    if (lower.endsWith(".ipa")) return [parseIpa(path)];
    if (lower.endsWith(".apk")) return [parseApk(path)];
    if (lower.endsWith(".aab")) return [parseAab(path)];
    throw new Error(`Unsupported file type: ${input}. Pass a project folder, .ipa, .apk or .aab.`);
  }

  const framework = detectFramework(path);
  const results: AppFacts[] = [];
  const wantIos = !opts.platform || opts.platform === "ios";
  const wantAndroid = !opts.platform || opts.platform === "android";

  const iosDir = findIosDir(path);
  if (wantIos && iosDir) results.push(parseIosProject(path, iosDir, framework));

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
    throw new Error(`No iOS (.xcodeproj) or Android (com.android.application) project found in ${input}.`);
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
