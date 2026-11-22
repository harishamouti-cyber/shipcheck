import type { AppFacts, DetectedSdk, NativeLib } from "../types.js";
import { ZipArchive } from "../util/zip.js";
import { parseAxml } from "../util/axml.js";
import { minLoadAlignment } from "../util/elf.js";
import { formFactorOf, manifestFromTree } from "./android-manifest.js";
import { findSignatureByGradle } from "../sdk-signatures.js";

const SIXTY_FOUR_BIT_ABIS = new Set(["arm64-v8a", "x86_64"]);

/** Parse a built .apk. */
export function parseApk(path: string, zip = ZipArchive.fromFile(path)): AppFacts {
  const notAudited: string[] = ["App source is not available in an APK; foreground-service usage is judged from the manifest only."];
  if (!zip.has("AndroidManifest.xml")) throw new Error("Not an APK: AndroidManifest.xml missing");
  const manifest = manifestFromTree(parseAxml(zip.read("AndroidManifest.xml")));

  // ---- SDKs from META-INF/<group>_<artifact>.version files (AndroidX / Google / Firebase ship these)
  const linkedSdks: DetectedSdk[] = [];
  let playBillingVersion: string | undefined;
  for (const e of zip.entries) {
    const m = e.name.match(/^META-INF\/([^/_]+)_([^/]+)\.version$/);
    if (!m) continue;
    const coord = `${m[1]}:${m[2]}`;
    const version = zip.read(e).toString("utf8").trim();
    const sig = findSignatureByGradle(coord);
    if (coord.startsWith("com.android.billingclient:billing")) playBillingVersion ??= version;
    if (!sig) continue;
    linkedSdks.push({ id: sig.id, name: coord, via: "gradle", version, evidence: { file: e.name, detail: `${coord}:${version}` }, filesAvailable: true });
  }
  const billingMeta = manifest.metaData["com.google.android.play.billingclient.version"];
  if (billingMeta) playBillingVersion = billingMeta;

  // ---- native libraries
  const nativeLibs: NativeLib[] = [];
  for (const e of zip.entries) {
    const m = e.name.match(/^lib\/([^/]+)\/[^/]+\.so$/);
    if (!m) continue;
    const abi = m[1]!;
    const lib: NativeLib = { path: e.name, abi };
    if (SIXTY_FOUR_BIT_ABIS.has(abi)) {
      try {
        lib.minLoadAlign = minLoadAlignment(zip.read(e));
      } catch {
        /* unreadable */
      }
      if (e.method === 0 && e.dataOffset % 16384 !== 0) lib.zipMisaligned16k = true;
    }
    nativeLibs.push(lib);
  }

  return {
    platform: "android",
    inputKind: "apk",
    framework: zip.has("assets/flutter_assets/AssetManifest.json") || nativeLibs.some((l) => l.path.endsWith("libflutter.so"))
      ? "flutter"
      : nativeLibs.some((l) => /libreactnative|libhermes/.test(l.path)) ? "react-native" : "native",
    root: path,
    bundleId: manifest.packageName,
    version: manifest.versionName,
    notAudited,
    listing: [],
    android: {
      manifest,
      manifestPath: "AndroidManifest.xml",
      targetSdk: manifest.usesSdk?.targetSdk,
      targetSdkSource: { file: "AndroidManifest.xml", detail: "uses-sdk targetSdkVersion" },
      minSdk: manifest.usesSdk?.minSdk,
      formFactor: formFactorOf(manifest),
      permissions: manifest.permissions,
      linkedSdks,
      playBillingVersion,
      playBillingEvidence: playBillingVersion
        ? { file: "AndroidManifest.xml", detail: `com.google.android.play.billingclient.version = ${playBillingVersion}` }
        : undefined,
      nativeLibs,
      startForegroundClasses: [],
      hasSource: false,
    },
  };
}
