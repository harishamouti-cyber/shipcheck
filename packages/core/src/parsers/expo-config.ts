import { join } from "node:path";
import type { AndroidManifestFacts, AppFacts, CodeUsage, DetectedSdk, Evidence, PrivacyManifest } from "../types.js";
import { exists, lineOf, readText } from "../util/fs.js";
import { IOS_RESOURCE_HINTS } from "../knowledge/ios-resources.js";
import { findSignatureByNpm } from "../sdk-signatures.js";
import { collectAppCode, crossPlatformDeps, readSources, scanPatterns, scanSignals } from "./app-code.js";
import { findPermissionUsage } from "./android-project.js";

/**
 * What Expo's own config plugins add when listed in app.json "plugins". Option names and default
 * strings follow each module's documented plugin options; only plugins the app lists are applied.
 */
const EXPO_PLUGINS: Record<string, { ios?: Record<string, [string, string]>; android?: string[] }> = {
  "expo-camera": {
    ios: { cameraPermission: ["NSCameraUsageDescription", "Allow $(PRODUCT_NAME) to access your camera"], microphonePermission: ["NSMicrophoneUsageDescription", "Allow $(PRODUCT_NAME) to access your microphone"] },
    android: ["android.permission.CAMERA", "android.permission.RECORD_AUDIO"],
  },
  "expo-image-picker": {
    ios: { photosPermission: ["NSPhotoLibraryUsageDescription", "Allow $(PRODUCT_NAME) to access your photos"], cameraPermission: ["NSCameraUsageDescription", "Allow $(PRODUCT_NAME) to access your camera"], microphonePermission: ["NSMicrophoneUsageDescription", "Allow $(PRODUCT_NAME) to access your microphone"] },
    android: ["android.permission.CAMERA", "android.permission.RECORD_AUDIO"],
  },
  "expo-location": {
    ios: { locationWhenInUsePermission: ["NSLocationWhenInUseUsageDescription", "Allow $(PRODUCT_NAME) to use your location"] },
    android: ["android.permission.ACCESS_COARSE_LOCATION", "android.permission.ACCESS_FINE_LOCATION"],
  },
  "expo-contacts": { ios: { contactsPermission: ["NSContactsUsageDescription", "Allow $(PRODUCT_NAME) to access your contacts"] }, android: ["android.permission.READ_CONTACTS", "android.permission.WRITE_CONTACTS"] },
  "expo-calendar": { ios: { calendarPermission: ["NSCalendarsUsageDescription", "Allow $(PRODUCT_NAME) to access your calendar"], remindersPermission: ["NSRemindersUsageDescription", "Allow $(PRODUCT_NAME) to access your reminders"] }, android: ["android.permission.READ_CALENDAR", "android.permission.WRITE_CALENDAR"] },
  "expo-media-library": { ios: { photosPermission: ["NSPhotoLibraryUsageDescription", "Allow $(PRODUCT_NAME) to access your photos"], savePhotosPermission: ["NSPhotoLibraryAddUsageDescription", "Allow $(PRODUCT_NAME) to save photos"] } },
  "expo-tracking-transparency": { ios: { userTrackingPermission: ["NSUserTrackingUsageDescription", "Allow this app to collect app-related data that can be used for tracking you or your device."] } },
  "expo-local-authentication": { ios: { faceIDPermission: ["NSFaceIDUsageDescription", "Allow $(PRODUCT_NAME) to use Face ID"] } },
  "expo-audio": { ios: { microphonePermission: ["NSMicrophoneUsageDescription", "Allow $(PRODUCT_NAME) to access your microphone"] }, android: ["android.permission.RECORD_AUDIO"] },
  "expo-av": { ios: { microphonePermission: ["NSMicrophoneUsageDescription", "Allow $(PRODUCT_NAME) to access your microphone"] }, android: ["android.permission.RECORD_AUDIO"] },
  "expo-sensors": { ios: { motionPermission: ["NSMotionUsageDescription", "Allow $(PRODUCT_NAME) to access your device motion"] } },
};

type ExpoConfig = {
  name?: string;
  version?: string;
  plugins?: (string | [string, Record<string, unknown>?])[];
  ios?: { config?: { usesNonExemptEncryption?: boolean }; bundleIdentifier?: string; buildNumber?: string; infoPlist?: Record<string, unknown>; privacyManifests?: PrivacyManifest; entitlements?: Record<string, unknown>; usesAppleSignIn?: boolean };
  android?: { package?: string; versionCode?: number; permissions?: string[]; blockedPermissions?: string[] };
};

/** Read app.json (or the JSON printed by `npx expo config --json`, saved as .shipcheck/expo-config.json). */
export function readExpoConfig(root: string): { config: ExpoConfig; file: string; text: string } | undefined {
  for (const name of [".shipcheck/expo-config.json", "app.json"]) {
    const file = join(root, name);
    const text = readText(file);
    if (!text) continue;
    try {
      const json = JSON.parse(text) as { expo?: ExpoConfig } & ExpoConfig;
      return { config: json.expo ?? json, file: name, text };
    } catch {
      /* fall through to the next candidate */
    }
  }
  return undefined;
}

/**
 * Expo managed project (no ios/ or android/ folder yet): build one AppFacts per platform from
 * app.json, the config plugins it lists, package.json and the app's JS/TS code.
 */
export function parseExpoProject(root: string, platforms: { ios: boolean; android: boolean }): AppFacts[] {
  const read = readExpoConfig(root);
  const cfg = read?.config ?? {};
  const cfgFile = read?.file ?? "package.json";
  const where = (needle: string): Evidence => ({ file: cfgFile, line: read && read.text.includes(needle) ? lineOf(read.text, read.text.indexOf(needle)) : undefined });
  const hasDynamicConfig = ["app.config.js", "app.config.ts", "app.config.mjs", "app.config.cjs"].find((f) => exists(join(root, f)));
  const baseNotes: string[] = [
    "Expo managed project: native files are generated at prebuild. Results come from app.json, its config plugins, package.json and your JS/TS code; scan the built .ipa / .aab for the final word.",
  ];
  // app.config.js/ts is code (we never run it) and can add or change anything in app.json.
  const complete = !hasDynamicConfig || cfgFile === ".shipcheck/expo-config.json";
  if (!complete) {
    baseNotes.push(
      `${hasDynamicConfig} is code, so ShipCheck doesn't run it: purpose strings, permissions and targetSdk weren't checked. Save the resolved config with \`npx expo config --json > .shipcheck/expo-config.json\` and scan again.`,
    );
  }

  const plugins = (cfg.plugins ?? []).map((p) => (Array.isArray(p) ? { name: p[0], opts: p[1] ?? {} } : { name: p, opts: {} as Record<string, unknown> }));
  const deps = crossPlatformDeps(root, root);
  const linked: DetectedSdk[] = deps.map((d) => ({ ...d, id: findSignatureByNpm(d.name)?.id ?? d.name }));
  const code = collectAppCode(root, "expo", {});
  const texts = readSources(root, code.files);
  const out: AppFacts[] = [];

  if (platforms.ios) {
    const infoPlist: Record<string, unknown> = { ...(cfg.ios?.infoPlist ?? {}) };
    const keyEvidence: Record<string, Evidence> = {};
    for (const k of Object.keys(infoPlist)) keyEvidence[k] = where(`"${k}"`);
    for (const p of plugins) {
      for (const [opt, [key, def]] of Object.entries(EXPO_PLUGINS[p.name]?.ios ?? {})) {
        const v = p.opts[opt];
        if (v === false || key in infoPlist) continue;
        infoPlist[key] = typeof v === "string" ? v : def;
        keyEvidence[key] = { ...where(typeof v === "string" ? `"${opt}"` : `"${p.name}"`), detail: typeof v === "string" ? `${p.name} ${opt}` : `${p.name} default ${key}` };
      }
    }
    if (cfg.ios?.bundleIdentifier) infoPlist.CFBundleIdentifier = cfg.ios.bundleIdentifier;
    if (typeof cfg.ios?.config?.usesNonExemptEncryption === "boolean" && !("ITSAppUsesNonExemptEncryption" in infoPlist)) {
      infoPlist.ITSAppUsesNonExemptEncryption = cfg.ios.config.usesNonExemptEncryption;
      keyEvidence.ITSAppUsesNonExemptEncryption = where('"usesNonExemptEncryption"');
    }
    const usesProtectedResources: CodeUsage[] = scanPatterns(texts, Object.entries(IOS_RESOURCE_HINTS).map(([key, h]) => ({ key, patterns: h.crossPatterns })), "plugin");
    for (const sdk of linked) {
      for (const r of findSignatureByNpm(sdk.name)?.impliesResources ?? []) {
        if (!usesProtectedResources.some((u) => u.key === r)) usesProtectedResources.push({ key: r, symbol: sdk.name, origin: "sdk", evidence: { ...sdk.evidence, detail: `${sdk.name} requests ${r} access` } });
      }
    }
    const entitlements = { ...(cfg.ios?.entitlements ?? {}), ...(cfg.ios?.usesAppleSignIn ? { "com.apple.developer.applesignin": ["Default"] } : {}) };
    out.push({
      platform: "ios",
      inputKind: "expo-config",
      framework: "expo",
      frameworkEvidence: { file: cfgFile, detail: "Expo managed project" },
      signals: scanSignals(texts, linked, { searched: code.searched, entitlements }),
      root,
      bundleId: cfg.ios?.bundleIdentifier,
      version: cfg.version,
      notAudited: [
        ...baseNotes,
        ...(cfg.ios?.bundleIdentifier || !complete ? [] : [`${cfgFile} has no expo.ios.bundleIdentifier.`]),
        "Privacy manifests are assembled at prebuild (app.json ios.privacyManifests plus each module's own); IOS-PRIV-001/002/003 were not checked. Scan the .ipa to check them.",
      ],
      listing: [],
      ios: {
        infoPlist,
        // Unknown when the config is dynamic: rules that look for missing keys then stay silent.
        infoPlistPath: complete ? cfgFile : undefined,
        infoPlistKeyEvidence: keyEvidence,
        privacyManifests: cfg.ios?.privacyManifests ? [{ path: cfgFile, owner: "app", data: cfg.ios.privacyManifests, inBuild: true }] : [],
        linkedSdks: linked.filter((d) => findSignatureByNpm(d.name)),
        allDependencies: deps.map((d) => d.name),
        entitlements,
        usesRequiredReasonApis: [],
        usesProtectedResources,
      },
    });
  }

  if (platforms.android) {
    const permissions = new Set<string>();
    const permissionEvidence: Record<string, Evidence> = {};
    const add = (p: string, e: Evidence) => {
      const full = p.includes(".") ? p : `android.permission.${p}`;
      if (permissions.has(full)) return;
      permissions.add(full);
      permissionEvidence[full] = { ...e, detail: full };
    };
    for (const p of cfg.android?.permissions ?? []) add(p, where(`"${p}"`));
    for (const p of plugins) for (const perm of EXPO_PLUGINS[p.name]?.android ?? []) add(perm, where(`"${p.name}"`));
    for (const b of cfg.android?.blockedPermissions ?? []) permissions.delete(b.includes(".") ? b : `android.permission.${b}`);
    const build = plugins.find((p) => p.name === "expo-build-properties")?.opts as { android?: { targetSdkVersion?: number; minSdkVersion?: number } } | undefined;
    const targetSdk = typeof build?.android?.targetSdkVersion === "number" ? build.android.targetSdkVersion : undefined;
    const manifest: AndroidManifestFacts = {
      packageName: cfg.android?.package,
      versionName: cfg.version,
      usesSdk: { targetSdk, minSdk: build?.android?.minSdkVersion },
      permissions: [...permissions],
      features: [],
      services: [],
      metaData: {},
      launcherCategories: [],
      permissionEvidence,
    };
    out.push({
      platform: "android",
      inputKind: "expo-config",
      framework: "expo",
      frameworkEvidence: { file: cfgFile, detail: "Expo managed project" },
      signals: scanSignals(texts, linked, { searched: code.searched }),
      root,
      bundleId: cfg.android?.package,
      version: cfg.version,
      notAudited: [
        ...baseNotes,
        ...(targetSdk || !complete ? [] : ["targetSdk comes from your Expo SDK version unless expo-build-properties sets it; it wasn't checked. Scan the .aab to check it."]),
        "Permissions that Expo modules add by themselves at build time aren't all known here; scan the .aab for the merged manifest.",
      ],
      listing: [],
      android: {
        manifest,
        manifestPath: complete ? cfgFile : undefined,
        targetSdk,
        targetSdkSource: targetSdk ? { ...where('"targetSdkVersion"'), detail: `expo-build-properties targetSdkVersion ${targetSdk}` } : undefined,
        minSdk: build?.android?.minSdkVersion,
        formFactor: "phone",
        permissions: manifest.permissions,
        linkedSdks: linked.filter((d) => findSignatureByNpm(d.name)),
        allDependencies: deps.map((d) => d.name),
        permissionUsage: complete && texts.length ? findPermissionUsage(manifest.permissions, texts, deps) : undefined,
        nativeLibs: [],
        startForegroundClasses: [],
        hasSource: false,
      },
    });
  }
  return out;
}

