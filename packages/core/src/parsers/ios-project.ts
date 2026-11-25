import { readFileSync, readdirSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { AppFacts, DetectedSdk, Evidence, Framework, MacDistribution, PrivacyManifest } from "../types.js";
import { DIRECT_PROJECT_NOTE, looksDirect, macProjectFacts } from "./mac-project.js";
import { exists, lineOf, readText, rel, walk } from "../util/fs.js";
import { parsePlist, plistKeyLine } from "../util/plist.js";
import { IOS_PROTECTED_RESOURCES, IOS_RESOURCE_HINTS } from "../knowledge/ios-resources.js";
import { collectAppCode, crossPlatformDeps, readSources, scanPatterns, scanSignals } from "./app-code.js";
import { REQUIRED_REASON_CATEGORIES } from "../knowledge/required-reason.js";
import { findSignatureByNpm, findSignatureByPod, findSignatureByPub, findSignatureBySpm } from "../sdk-signatures.js";
import { scanSources } from "./scan-code.js";
import { readAppleListing, readAppleReviewInfo } from "./listing.js";
import { transparentPixels } from "../util/png.js";
import { mainAppTarget, mainTargetSettings, outOfScope } from "./pbxproj.js";

const SOURCE_EXTS = [".swift", ".m", ".mm", ".h", ".c", ".cpp"];
const NON_APP_TARGET = /(Tests?|UITests|Extension|Widget|Watch|Intents|Clip|NotificationService|Share|Keyboard)(\b|\/|$)/i;

/**
 * Parse an Xcode project folder (native, or the ios/ folder of a Flutter / React Native app).
 * `root` is what the user asked to scan; `iosDir` is the folder holding the .xcodeproj.
 */
export function parseIosProject(root: string, iosDir: string, framework: Framework, opts: { as?: "ios" | "macos"; distribution?: MacDistribution } = {}): AppFacts {
  const notAudited: string[] = [];
  const pbxPath = findPbxproj(iosDir);
  const pbx = pbxPath ? readText(pbxPath) : undefined;
  if (!pbx) notAudited.push("No .xcodeproj found: build settings (bundle id, generated Info.plist keys) were not read.");

  // ---- Info.plist (file + INFOPLIST_KEY_* build settings for generated plists)
  // The project's app target decides (its INFOPLIST_FILE); guessing by folder is the fallback for unusual projects.
  const platform = opts.as ?? (pbx?.match(/SDKROOT = (\w+);/)?.[1] === "macosx" ? "macos" : "ios");
  const mainTarget = pbx ? mainAppTarget(pbx, iosDir, platform, opts.distribution) : undefined;
  const skip = pbx && mainTarget ? outOfScope(pbx, iosDir, platform) : () => false;
  const inScope = (abs: string) => !skip(rel(iosDir, abs));
  const plists = walk(iosDir, { exts: ["Info.plist"] }).filter((p) => basename(p) === "Info.plist");
  const appPlists = plists.filter((p) => !NON_APP_TARGET.test(rel(iosDir, p)));
  const declared = mainTarget?.resolve(mainTarget.settings.INFOPLIST_FILE)?.replace(/^\$[({](?:SRCROOT|PROJECT_DIR)[)}]\/?/, "").replace(/^\.\//, "");
  const declaredAbs = declared && !/\$[({]/.test(declared) ? join(iosDir, declared) : undefined;
  const chosen = declaredAbs && exists(declaredAbs) ? declaredAbs : mainTarget && !declared && mainTarget.settings.GENERATE_INFOPLIST_FILE ? undefined : pickMainPlist(appPlists.length ? appPlists : plists);
  let infoPlist: Record<string, unknown> = {};
  const infoPlistKeyEvidence: Record<string, Evidence> = {};
  if (chosen) {
    const raw = readText(chosen);
    infoPlist = (raw && parsePlist(Buffer.from(raw))) || {};
    for (const key of Object.keys(infoPlist)) {
      const line = raw ? plistKeyLine(raw, key) : undefined;
      infoPlistKeyEvidence[key] = { file: rel(root, chosen), line };
    }
  }
  // Build settings of the main app target (not extensions/tests), with xcconfig variables resolved.
  const target = mainTarget ?? (pbx ? mainTargetSettings(pbx, iosDir, chosen ? rel(iosDir, chosen) : undefined) : undefined);
  if (target) {
    for (const [k, v] of Object.entries(target.settings)) {
      const cond = k.match(/^INFOPLIST_KEY_(\w+)(?:\[sdk=(iphone(?:os|simulator)|macosx)[^\]]*\])?$/);
      // A setting can be limited to one SDK: INFOPLIST_KEY_UILaunchScreen_Generation[sdk=iphoneos*].
      const key = cond && (!cond[2] || cond[2] === (platform === "macos" ? "macosx" : "iphoneos")) ? cond[1] : undefined;
      if (key && !(key in infoPlist)) {
        infoPlist[key] = target.resolve(v) ?? v;
        const idx = pbx!.indexOf(k);
        infoPlistKeyEvidence[key] = { file: rel(root, pbxPath!), line: idx >= 0 ? lineOf(pbx!, idx) : undefined };
      }
    }
  }

  // ---- bundle id / version
  const pick = (plistVal: unknown, setting: string) => {
    const v = str(plistVal);
    const resolved = target?.resolve(v && v.includes("$") ? v : v ?? target.settings[setting]);
    const out = resolved && !resolved.includes("$") ? resolved : target?.resolve(target.settings[setting]);
    return out && !/\$[({]/.test(out) ? out : v && !v.includes("$") ? v : undefined;
  };
  const bundleId = pick(infoPlist.CFBundleIdentifier, "PRODUCT_BUNDLE_IDENTIFIER");
  const version = pick(infoPlist.CFBundleShortVersionString, "MARKETING_VERSION");
  if (!bundleId) notAudited.push("Bundle identifier could not be resolved (it may come from an xcconfig file that isn't in the repo).");

  // ---- privacy manifests (app-owned)
  const syncedGroups = !!pbx?.includes("PBXFileSystemSynchronizedRootGroup");
  const privacyManifests = walk(iosDir, { exts: [".xcprivacy"] })
    .filter((p) => !NON_APP_TARGET.test(rel(iosDir, p)) && inScope(p))
    .map((p) => {
      const raw = readText(p) ?? "";
      const data = (parsePlist(Buffer.from(raw)) ?? {}) as PrivacyManifest;
      const inBuild = !pbx ? undefined : syncedGroups || pbx.includes(basename(p));
      return { path: rel(root, p), owner: "app" as string, data, inBuild };
    });

  // ---- entitlements
  let entitlements: Record<string, unknown> = {};
  for (const e of walk(iosDir, { exts: [".entitlements"] }).filter((p) => !NON_APP_TARGET.test(rel(iosDir, p)))) {
    const raw = readText(e);
    entitlements = { ...entitlements, ...((raw && parsePlist(Buffer.from(raw))) || {}) };
  }

  // ---- SDKs
  const linkedSdks = detectIosSdks(root, iosDir);
  // SDKs' own privacy manifests (CocoaPods sources checked in or installed): what each SDK says it collects.
  for (const sdk of linkedSdks) {
    if (sdk.via !== "pod" || !sdk.filesAvailable || !sdk.hasPrivacyManifest) continue;
    for (const p of walk(join(iosDir, "Pods", sdk.name), { exts: [".xcprivacy"], skipDirs: new Set() })) {
      const data = (parsePlist(Buffer.from(readText(p) ?? "")) ?? {}) as PrivacyManifest;
      privacyManifests.push({ path: rel(root, p), owner: sdk.name, data, inBuild: true });
    }
  }

  // ---- code usage
  const sources = walk(iosDir, { exts: SOURCE_EXTS }).filter(inScope);
  const usesProtectedResources = scanSources(root, sources, IOS_PROTECTED_RESOURCES.map((r) => ({ key: r.id, patterns: r.patterns })));
  const uiWebView = scanSources(root, sources.filter((f) => !/\/Pods\//.test(f)), [{ key: "UIWebView", patterns: [/\bUIWebView\s*\(|:\s*UIWebView\b|\bUIWebView\s*\*|\[UIWebView\b/] }]).map((u) => u.evidence);
  const usesRequiredReasonApis = scanSources(root, sources, REQUIRED_REASON_CATEGORIES.map((c) => ({ key: c.key, patterns: c.patterns })));

  // SDK-implied resources (Flutter / RN plugins call the APIs inside the plugin, not in app code).
  for (const sdk of linkedSdks) {
    const sig = findSignatureByPub(sdk.name) ?? findSignatureByNpm(sdk.name);
    for (const r of sig?.impliesResources ?? []) {
      if (!usesProtectedResources.some((u) => u.key === r)) {
        usesProtectedResources.push({ key: r, symbol: sdk.name, origin: "sdk", evidence: { ...sdk.evidence, detail: `${sdk.name} requests ${r} access` } });
      }
    }
  }

  // App code in the framework's own language (Dart for Flutter, JS/TS for React Native / Expo) plus UI strings.
  const code = collectAppCode(root, framework, { iosDir });
  const texts = readSources(root, code.files.filter((f) => !f.startsWith(iosDir) || inScope(f)));
  const crossTexts = texts.filter((t) => /\.(dart|[jt]sx?|mjs)$/.test(t.file));
  if (crossTexts.length) {
    for (const u of scanPatterns(crossTexts, Object.entries(IOS_RESOURCE_HINTS).map(([key, h]) => ({ key, patterns: h.crossPatterns })), "plugin")) {
      if (usesProtectedResources.some((x) => x.key === u.key && x.origin !== "sdk")) continue;
      // A Dart/JS call is stronger evidence than "this plugin can ask for it": replace the SDK hint.
      for (let i = usesProtectedResources.length - 1; i >= 0; i--) if (usesProtectedResources[i]!.key === u.key) usesProtectedResources.splice(i, 1);
      usesProtectedResources.push(u);
    }
  }
  const projectDir = framework === "native" ? iosDir : dirname(iosDir);
  const allDeps = [...linkedSdks, ...(framework === "native" ? [] : crossPlatformDeps(root, projectDir).filter((d) => !linkedSdks.some((l) => l.name === d.name)))];
  const signals = scanSignals(texts, allDeps, { searched: code.searched, entitlements });

  if ((framework === "flutter" || framework === "react-native" || framework === "expo") && !crossTexts.length) {
    notAudited.push(`No ${framework === "flutter" ? "Dart (lib/)" : "JavaScript/TypeScript"} app code was found; plugin permissions are inferred from dependencies only.`);
  }
  if (!sources.length && framework === "native") notAudited.push("No Swift/Objective-C source files found to scan.");

  const sdkroot = target?.settings.SDKROOT ?? (pbx?.match(/SDKROOT = (\w+);/)?.[1]);
  const isMac = opts.as ? opts.as === "macos" : sdkroot === "macosx";
  const mac = isMac && pbx && pbxPath
    ? macProjectFacts({ root, iosDir, pbx, pbxPath, bundleId, infoPlist, infoPlistPath: chosen ? rel(root, chosen) : undefined, linkedSdks, texts, distribution: opts.distribution })
    : undefined;
  if (mac) entitlements = mac.entitlements;
  if (mac?.macos.distribution === "direct") notAudited.push(DIRECT_PROJECT_NOTE);
  const hint = mac ? looksDirect(mac.macos) : undefined;
  if (hint) notAudited.unshift(hint);
  if (mac?.macos.catalyst) notAudited.push("This is the Mac Catalyst build of an iPad app target; Mac App Store rules were run on its Mac settings (`[sdk=macosx*]` overrides).");

  return {
    platform: isMac ? "macos" : "ios",
    macos: mac?.macos,
    inputKind: "xcode-project",
    framework,
    frameworkEvidence: frameworkEvidenceFor(root, framework),
    signals,
    root,
    bundleId,
    version,
    notAudited,
    listing: readAppleListing(root, [iosDir, root]),
    reviewInfo: readAppleReviewInfo(root, [iosDir, root]),
    ios: {
      infoPlist,
      infoPlistPath: chosen ? rel(root, chosen) : undefined,
      allDependencies: allDeps.map((d) => d.name),
      infoPlistKeyEvidence,
      privacyManifests,
      linkedSdks,
      entitlements,
      usesRequiredReasonApis,
      usesProtectedResources,
      pbxprojText: pbx,
      uiWebView,
      deviceFamily: isMac ? undefined : deviceFamily(target),
      appIcon: isMac || framework === "expo" ? undefined : appIcon(root, iosDir, target?.resolve(target.settings.ASSETCATALOG_COMPILER_APPICON_NAME), inScope),
    },
  };
}

/** TARGETED_DEVICE_FAMILY of an iPhone/iPad target. Undefined for tvOS, watchOS and visionOS targets, or when unknown. */
function deviceFamily(target: { settings: Record<string, string>; resolve: (v: string | undefined) => string | undefined } | undefined): number[] | undefined {
  if (!target) return undefined;
  const sdk = target.resolve(target.settings.SDKROOT) ?? "";
  if (/tvos|watchos|xros|macosx/.test(sdk)) return undefined;
  const raw = target.resolve(target.settings.TARGETED_DEVICE_FAMILY);
  const list = raw?.replace(/"/g, "").split(",").map((x) => Number(x.trim())).filter((n) => n > 0);
  return list?.length ? list : undefined;
}

/** A problem with the App Store (1024×1024) icon of the app's icon set, if the project has one we can read. */
function appIcon(root: string, iosDir: string, setName: string | undefined, inScope: (abs: string) => boolean): NonNullable<AppFacts["ios"]>["appIcon"] {
  const name = setName && !/\$[({]/.test(setName) ? setName.replace(/"/g, "") : "AppIcon";
  const sets = walk(iosDir, { exts: ["Contents.json"], assets: true }).filter((p) => p.endsWith(`/${name}.appiconset/Contents.json`) && inScope(p) && !NON_APP_TARGET.test(rel(iosDir, p)));
  if (sets.length !== 1) return undefined; // none (Icon Composer, generated) or several: not ours to guess
  if (walk(iosDir, { exts: ["icon.json"] }).some((p) => p.endsWith(`/${name}.icon/icon.json`))) return undefined;
  let json: { images?: { size?: string; scale?: string; idiom?: string; platform?: string; filename?: string; appearances?: unknown }[] };
  try {
    json = JSON.parse(readText(sets[0]!) ?? "");
  } catch {
    return undefined;
  }
  // Dark and tinted variants (appearances) are meant to be transparent.
  const store = (json.images ?? []).filter((i) => i.size === "1024x1024" && !i.appearances && (i.idiom === "ios-marketing" || (i.idiom === "universal" && i.platform === "ios")));
  if (!store.length) return (json.images ?? []).some((i) => i.idiom === "iphone" || i.idiom === "ipad" || i.platform === "ios") ? { name, problem: "missing", evidence: { file: rel(root, sets[0]!), detail: "no 1024x1024 slot" } } : undefined;
  const file = store.find((i) => i.filename)?.filename;
  if (!file) return { name, problem: "missing", evidence: { file: rel(root, sets[0]!), detail: "the 1024x1024 slot has no image" } };
  const path = join(dirname(sets[0]!), file);
  if (!exists(path)) return undefined; // not in the repo (generated at build time)
  const head = readFileSync(path);
  if (head.length < 33 || head.readUInt32BE(0) !== 0x89504e47) return undefined;
  const w = head.readUInt32BE(16);
  const h = head.readUInt32BE(20);
  const evidence = { file: rel(root, path) };
  if (w !== 1024 || h !== 1024) return { name, problem: "size", size: `${w}×${h}`, evidence: { ...evidence, detail: `${w}×${h}` } };
  // An opaque alpha channel is dropped when Xcode compiles the catalog; see-through pixels are not.
  const clear = transparentPixels(head);
  return clear ? { name, problem: "alpha", evidence: { ...evidence, detail: `${clear} see-through pixels` } } : undefined;
}

function findPbxproj(dir: string): string | undefined {
  const candidates: string[] = [];
  for (const name of safeList(dir)) {
    if (name.endsWith(".xcodeproj") && name !== "Pods.xcodeproj") {
      const p = join(dir, name, "project.pbxproj");
      if (exists(p)) candidates.push(p);
    }
  }
  return candidates[0];
}

function pickMainPlist(plists: string[]): string | undefined {
  // Prefer an application plist, then the shortest path (top-level app folder).
  const scored = plists.map((p) => {
    const raw = readText(p) ?? "";
    const isApp = /<key>CFBundlePackageType<\/key>\s*<string>(APPL|\$\(PRODUCT_BUNDLE_PACKAGE_TYPE\))<\/string>/.test(raw);
    const hasUsage = /UsageDescription<\/key>/.test(raw);
    return { p, score: (isApp ? 10 : 0) + (hasUsage ? 5 : 0) - p.split("/").length * 0.1 };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.p;
}

function str(v: unknown): string | undefined {
  return typeof v === "string" ? v : undefined;
}

function safeList(d: string): string[] {
  try {
    return readdirSync(d);
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------- SDK detection

export function detectIosSdks(root: string, iosDir: string): DetectedSdk[] {
  const sdks: DetectedSdk[] = [];
  const seen = new Set<string>();
  const add = (s: DetectedSdk) => {
    const k = `${s.via}:${s.name.toLowerCase()}`;
    if (seen.has(k)) return;
    seen.add(k);
    sdks.push(s);
  };

  // CocoaPods
  const podLock = join(iosDir, "Podfile.lock");
  const podsDir = join(iosDir, "Pods");
  const lockText = readText(podLock);
  if (lockText) {
    const podsSection = lockText.split(/\n(?=[A-Z ]+:\n)/)[0] ?? "";
    const re = /^\s{2}- "?([^\s("]+)\s+\(([^)]+)\)/gm;
    let m: RegExpExecArray | null;
    const rootNames = new Map<string, string>();
    while ((m = re.exec(podsSection))) {
      const rootName = m[1]!.split("/")[0]!;
      if (!rootNames.has(rootName)) rootNames.set(rootName, m[2]!);
    }
    for (const [name, version] of rootNames) {
      const podDir = join(podsDir, name);
      const filesAvailable = exists(podDir) && isDir(podDir);
      add({
        id: findSignatureByPod(name)?.id ?? name,
        name,
        via: "pod",
        version,
        evidence: { file: rel(root, podLock), line: lineOf(lockText, lockText.indexOf(`- ${name} (`)), detail: `${name} (${version})` },
        filesAvailable,
        hasPrivacyManifest: filesAvailable ? walk(podDir, { exts: [".xcprivacy"], skipDirs: new Set() }).length > 0 : undefined,
      });
    }
  }

  // Swift Package Manager (Package.resolved v1/v2/v3)
  for (const resolved of findPackageResolved(iosDir)) {
    const text = readText(resolved);
    if (!text) continue;
    try {
      const json = JSON.parse(text) as { pins?: any[]; object?: { pins?: any[] } };
      const pins = json.pins ?? json.object?.pins ?? [];
      for (const pin of pins) {
        const identity: string = pin.identity ?? pin.package ?? "";
        if (!identity) continue;
        const version: string | undefined = pin.state?.version ?? undefined;
        add({
          id: findSignatureBySpm(identity)?.id ?? identity,
          name: identity,
          via: "spm",
          version,
          evidence: { file: rel(root, resolved), line: lineOf(text, Math.max(0, text.indexOf(`"${identity}"`))), detail: `${identity}${version ? ` (${version})` : ""}` },
          filesAvailable: false,
        });
      }
    } catch {
      /* ignore malformed */
    }
  }

  // React Native (package.json next to ios/)
  const pkgJson = join(dirname(iosDir), "package.json");
  const pkgText = iosDir !== root || exists(pkgJson) ? readText(pkgJson) : undefined;
  if (pkgText) {
    try {
      const pkg = JSON.parse(pkgText) as { dependencies?: Record<string, string> };
      for (const [name, version] of Object.entries(pkg.dependencies ?? {})) {
        const sig = findSignatureByNpm(name);
        if (!sig && name !== "react-native") continue;
        add({ id: sig?.id ?? name, name, via: "npm", version, evidence: { file: rel(root, pkgJson), detail: `${name}@${version}` }, filesAvailable: false });
      }
    } catch {
      /* ignore */
    }
  }

  // Flutter (pubspec.lock next to ios/)
  const pubLock = join(dirname(iosDir), "pubspec.lock");
  const pubText = readText(pubLock);
  if (pubText) {
    const re = /^ {2}([a-z0-9_]+):\n(?:\s{4}.*\n)*?\s{4}version: "([^"]+)"/gm;
    let m: RegExpExecArray | null;
    while ((m = re.exec(pubText))) {
      add({ id: findSignatureByPub(m[1]!)?.id ?? m[1]!, name: m[1]!, via: "pub", version: m[2], evidence: { file: rel(root, pubLock), line: lineOf(pubText, m.index), detail: `${m[1]} (${m[2]})` }, filesAvailable: false });
    }
    add({ id: "Flutter", name: "Flutter", via: "pub", evidence: { file: rel(root, pubLock), detail: "Flutter engine" }, filesAvailable: false });
  }

  return sdks;
}

function findPackageResolved(iosDir: string): string[] {
  const out: string[] = [];
  const direct = join(iosDir, "Package.resolved");
  if (exists(direct)) out.push(direct);
  for (const name of safeList(iosDir)) {
    if (name.endsWith(".xcworkspace")) {
      const p = join(iosDir, name, "xcshareddata", "swiftpm", "Package.resolved");
      if (exists(p)) out.push(p);
    }
    if (name.endsWith(".xcodeproj")) {
      const p = join(iosDir, name, "project.xcworkspace", "xcshareddata", "swiftpm", "Package.resolved");
      if (exists(p)) out.push(p);
    }
  }
  return out;
}

function isDir(p: string): boolean {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/** Evidence for the framework label of a project folder. */
export function frameworkEvidenceFor(root: string, framework: Framework): Evidence | undefined {
  if (framework === "flutter") return { file: "pubspec.yaml", detail: "Flutter project (pubspec.yaml)" };
  if (framework === "react-native") return { file: "package.json", detail: "react-native dependency" };
  if (framework === "expo") return { file: exists(join(root, "app.json")) ? "app.json" : "package.json", detail: "Expo project" };
  return undefined;
}
