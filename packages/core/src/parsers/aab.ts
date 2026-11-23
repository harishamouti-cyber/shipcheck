import type { AppFacts } from "../types.js";
import { ZipArchive } from "../util/zip.js";
import { parseProtoXml } from "../util/proto-xml.js";
import { manifestFromTree } from "./android-manifest.js";
import { androidBinaryFacts, AAB_LAYOUT } from "./android-binary.js";

/**
 * Parse an Android App Bundle (.aab). It's a ZIP with one folder per module; the base module's
 * manifest is base/manifest/AndroidManifest.xml in aapt2's protobuf XML format (not the binary
 * XML used in APKs). Decoded in pure JS, so bundletool and Java aren't needed.
 * Layout: https://developer.android.com/guide/app-bundle/app-bundle-format
 */
export function parseAab(path: string, zip = ZipArchive.fromFile(path)): AppFacts {
  const notAudited: string[] = [
    "App source is not available in an app bundle; foreground-service usage is judged from the manifest only.",
    "Play builds the final APKs from this bundle: 16 KB zip alignment is handled by Play, so only native library ELF alignment is checked.",
  ];
  if (!zip.has(AAB_LAYOUT.manifestPath)) {
    throw new Error("This doesn't look like an Android App Bundle (no base/manifest/AndroidManifest.xml inside). Upload the .aab that Android Studio or `./gradlew bundleRelease` builds.");
  }
  const manifest = manifestFromTree(parseProtoXml(zip.read(AAB_LAYOUT.manifestPath)));
  manifest.permissionEvidence = {};
  for (const p of manifest.permissions) manifest.permissionEvidence[p] = { file: AAB_LAYOUT.manifestPath, detail: p };
  for (const s of manifest.services) s.manifestFile = AAB_LAYOUT.manifestPath;

  // Feature modules (on-demand / dynamic delivery) keep their own manifest; merge what they add.
  const features = zip.entries.map((e) => e.name.match(/^([^/]+)\/manifest\/AndroidManifest\.xml$/)?.[1]).filter((m): m is string => !!m && m !== "base");
  for (const mod of features) {
    const file = `${mod}/manifest/AndroidManifest.xml`;
    try {
      const f = manifestFromTree(parseProtoXml(zip.read(file)));
      for (const p of f.permissions) {
        if (manifest.permissions.includes(p)) continue;
        manifest.permissions.push(p);
        manifest.permissionEvidence[p] = { file, detail: p };
      }
      for (const s of f.services) manifest.services.push({ ...s, manifestFile: file });
    } catch {
      notAudited.push(`Feature module manifest ${file} could not be read.`);
    }
  }
  if (!manifest.usesSdk?.targetSdk) {
    notAudited.push("The bundle's manifest has no targetSdkVersion (it's normally written by the Android Gradle plugin); targetSdk was not checked.");
  }
  return androidBinaryFacts(path, zip, manifest, AAB_LAYOUT, notAudited);
}
