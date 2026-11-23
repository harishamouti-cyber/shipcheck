import type { AndroidManifestFacts, AppFacts, DetectedSdk, Evidence, Framework, InputKind, NativeLib } from "../types.js";
import type { ZipArchive } from "../util/zip.js";
import { minLoadAlignment } from "../util/elf.js";
import { formFactorOf } from "./android-manifest.js";
import { findSignatureByGradle, findSignaturesInDex } from "../sdk-signatures.js";
import { printableStrings, scanSignals, type TextSource } from "./app-code.js";

const SIXTY_FOUR_BIT_ABIS = new Set(["arm64-v8a", "x86_64"]);
/** Stop reading binary text after this much, so a huge app can't exhaust memory. */
const TEXT_BUDGET = 96 * 1024 * 1024;

/**
 * Where things live inside a built Android file. An APK keeps them at the root;
 * an App Bundle keeps the base module under base/ (dex/, lib/, assets/, root/ for APK-root files).
 */
export type AndroidLayout = {
  kind: Extract<InputKind, "apk" | "aab">;
  manifestPath: string;
  dexPrefix: string; // "" (classes.dex at root) or "base/dex/"
  libPrefix: string; // "lib/" or "base/lib/"
  assetsPrefix: string; // "assets/" or "base/assets/"
  metaInfPrefix: string; // "META-INF/" or "base/root/META-INF/"
  resourceText: string[]; // resources.arsc or base/resources.pb
};

export const APK_LAYOUT: AndroidLayout = {
  kind: "apk", manifestPath: "AndroidManifest.xml", dexPrefix: "", libPrefix: "lib/", assetsPrefix: "assets/", metaInfPrefix: "META-INF/", resourceText: ["resources.arsc"],
};
export const AAB_LAYOUT: AndroidLayout = {
  kind: "aab", manifestPath: "base/manifest/AndroidManifest.xml", dexPrefix: "base/dex/", libPrefix: "base/lib/", assetsPrefix: "base/assets/", metaInfPrefix: "base/root/META-INF/", resourceText: ["base/resources.pb"],
};

/** Build AppFacts for a built Android file once its manifest has been decoded. */
export function androidBinaryFacts(path: string, zip: ZipArchive, manifest: AndroidManifestFacts, layout: AndroidLayout, notAudited: string[]): AppFacts {
  // ---- SDKs from META-INF/<group>_<artifact>.version files (AndroidX / Google / Firebase ship these)
  const linkedSdks: DetectedSdk[] = [];
  const seen = new Set<string>();
  let playBillingVersion: string | undefined;
  const metaRe = new RegExp(`^${escape(layout.metaInfPrefix)}([^/_]+)_([^/]+)\\.version$`);
  for (const e of zip.entries) {
    const m = e.name.match(metaRe);
    if (!m) continue;
    const coord = `${m[1]}:${m[2]}`;
    const version = zip.read(e).toString("utf8").trim();
    const sig = findSignatureByGradle(coord);
    if (coord.startsWith("com.android.billingclient:billing")) playBillingVersion ??= version;
    if (!sig || seen.has(sig.id)) continue;
    seen.add(sig.id);
    linkedSdks.push({ id: sig.id, name: coord, via: "gradle", version, evidence: { file: e.name, detail: `${coord}:${version}` }, filesAvailable: true });
  }
  const billingMeta = manifest.metaData["com.google.android.play.billingclient.version"];
  if (billingMeta) playBillingVersion = billingMeta;

  // ---- DEX: SDK class packages and string literals
  const texts: TextSource[] = [];
  let budget = TEXT_BUDGET;
  const dexRe = new RegExp(`^${escape(layout.dexPrefix)}classes\\d*\\.dex$`);
  for (const e of zip.entries) {
    if (!dexRe.test(e.name) || budget <= 0) continue;
    const dex = zip.read(e);
    for (const sig of findSignaturesInDex(dex)) {
      if (seen.has(sig.id)) continue;
      seen.add(sig.id);
      linkedSdks.push({ id: sig.id, name: sig.name, via: "binary", evidence: { file: e.name, detail: `${sig.name} classes in DEX` }, filesAvailable: true });
    }
    const text = printableStrings(dex, 6, budget);
    budget -= text.length;
    texts.push({ file: e.name, text, lines: false, code: false });
  }

  // ---- native libraries
  const nativeLibs: NativeLib[] = [];
  const libRe = new RegExp(`^${escape(layout.libPrefix)}([^/]+)/[^/]+\\.so$`);
  for (const e of zip.entries) {
    const m = e.name.match(libRe);
    if (!m) continue;
    const abi = m[1]!;
    const lib: NativeLib = { path: e.name, abi };
    if (SIXTY_FOUR_BIT_ABIS.has(abi)) {
      try {
        lib.minLoadAlign = minLoadAlignment(zip.read(e));
      } catch {
        /* unreadable */
      }
      // Zip alignment only matters in an APK; Play aligns the APKs it builds from a bundle.
      if (layout.kind === "apk" && e.method === 0 && e.dataOffset % 16384 !== 0) lib.zipMisaligned16k = true;
    }
    nativeLibs.push(lib);
  }

  // ---- framework (built binary)
  const has = (n: string) => zip.has(n);
  const libNamed = (re: RegExp) => nativeLibs.find((l) => re.test(l.path));
  let framework: Framework = "native";
  let frameworkEvidence: Evidence | undefined;
  const flutterLib = libNamed(/\/libflutter\.so$/);
  const jsBundle = `${layout.assetsPrefix}index.android.bundle`;
  const expoConfig = [`${layout.assetsPrefix}app.config`, `${layout.assetsPrefix}app.manifest`].find(has);
  if (flutterLib || has(`${layout.assetsPrefix}flutter_assets/AssetManifest.json`) || has(`${layout.assetsPrefix}flutter_assets/AssetManifest.bin`)) {
    framework = "flutter";
    frameworkEvidence = { file: flutterLib?.path ?? `${layout.assetsPrefix}flutter_assets/`, detail: "Flutter engine" };
  } else if (expoConfig || Object.keys(manifest.metaData).some((k) => k.startsWith("expo.modules."))) {
    framework = "expo";
    frameworkEvidence = { file: expoConfig ?? layout.manifestPath, detail: "Expo app config" };
  } else if (has(jsBundle) || libNamed(/\/lib(reactnative\w*|hermes\w*|jsc)\.so$/)) {
    framework = "react-native";
    frameworkEvidence = { file: has(jsBundle) ? jsBundle : libNamed(/\/lib(reactnative\w*|hermes\w*)\.so$/)!.path, detail: "React Native" };
  }

  // Cross-platform app code ships as a JS bundle (React Native / Expo) or a Dart AOT library (Flutter).
  const searched = ["DEX strings"];
  if (has(jsBundle) && budget > 0) {
    const t = printableStrings(zip.read(jsBundle), 6, budget);
    budget -= t.length;
    texts.push({ file: jsBundle, text: t, lines: false, code: false });
    searched.push("JS bundle");
  }
  for (const l of nativeLibs.filter((l) => /\/libapp\.so$/.test(l.path) && l.abi === "arm64-v8a").slice(0, 1)) {
    if (budget <= 0) break;
    const t = printableStrings(zip.read(l.path), 6, budget);
    budget -= t.length;
    texts.push({ file: l.path, text: t, lines: false, code: false });
    searched.push("Dart AOT strings");
  }
  for (const r of layout.resourceText) {
    if (!has(r) || budget <= 0) continue;
    const buf = zip.read(r);
    const t = printableStrings(buf, 6, budget) + "\n" + printableUtf16(buf, 6);
    budget -= t.length;
    texts.push({ file: r, text: t, lines: false, code: false });
    searched.push("UI strings");
  }
  if (budget <= 0) notAudited.push("This build is very large; only part of its code text was searched for account, login and AI signals.");
  const signals = scanSignals(texts, linkedSdks, { searched, binary: true });

  return {
    platform: "android",
    inputKind: layout.kind,
    framework,
    frameworkEvidence,
    signals,
    root: path,
    bundleId: manifest.packageName,
    version: manifest.versionName,
    notAudited,
    listing: [],
    android: {
      manifest,
      manifestPath: layout.manifestPath,
      targetSdk: manifest.usesSdk?.targetSdk,
      targetSdkSource: { file: layout.manifestPath, detail: "uses-sdk targetSdkVersion" },
      minSdk: manifest.usesSdk?.minSdk,
      formFactor: formFactorOf(manifest),
      permissions: manifest.permissions,
      linkedSdks,
      playBillingVersion,
      playBillingEvidence: playBillingVersion
        ? { file: layout.manifestPath, detail: `com.google.android.play.billingclient.version = ${playBillingVersion}` }
        : undefined,
      nativeLibs,
      startForegroundClasses: [],
      hasSource: false,
    },
  };
}

/** Printable runs of UTF-16LE text (resources.arsc string pools may be UTF-16). */
export function printableUtf16(buf: Buffer, minLen = 6, maxOut = 8 * 1024 * 1024): string {
  const parts: string[] = [];
  let start = -1;
  let total = 0;
  for (let i = 0; i + 1 <= buf.length; i += 2) {
    const c = i + 1 < buf.length ? buf[i]! : 0;
    const hi = i + 1 < buf.length ? buf[i + 1]! : 1;
    const printable = hi === 0 && c >= 0x20 && c < 0x7f;
    if (printable) {
      if (start < 0) start = i;
    } else if (start >= 0) {
      if ((i - start) / 2 >= minLen) {
        parts.push(buf.toString("utf16le", start, i));
        total += (i - start) / 2;
        if (total > maxOut) break;
      }
      start = -1;
    }
  }
  return parts.join("\n");
}

function escape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
}
