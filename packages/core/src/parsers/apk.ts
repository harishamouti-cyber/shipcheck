import type { AppFacts } from "../types.js";
import { ZipArchive } from "../util/zip.js";
import { parseAxml } from "../util/axml.js";
import { manifestFromTree } from "./android-manifest.js";
import { androidBinaryFacts, APK_LAYOUT } from "./android-binary.js";

/** Parse a built .apk. */
export function parseApk(path: string, zip = ZipArchive.fromFile(path)): AppFacts {
  const notAudited: string[] = ["App source is not available in an APK; foreground-service usage is judged from the manifest only."];
  if (!zip.has("AndroidManifest.xml")) throw new Error("Not an APK: AndroidManifest.xml missing");
  const manifest = manifestFromTree(parseAxml(zip.read("AndroidManifest.xml")));
  return androidBinaryFacts(path, zip, manifest, APK_LAYOUT, notAudited);
}
