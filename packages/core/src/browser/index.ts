/**
 * Scan a built app entirely in the browser (a Web Worker): .ipa, .apk, .aab, a zipped Mac .app, or
 * a .pkg. The file never leaves the user's computer; only the report is sent to the dashboard.
 * Built by `tsup.browser.config.ts` with Node built-ins swapped for browser versions (see ./shims).
 */
import type { MacDistribution, ScanReport } from "../types.js";
import { ZipArchive } from "../util/zip.js";
import { parseIpa } from "../parsers/ipa.js";
import { parseApk } from "../parsers/apk.js";
import { parseAab } from "../parsers/aab.js";
import { parsePkg } from "../parsers/mac-pkg.js";
import { parseZip } from "../parsers/detect.js";
import { runRules } from "../engine.js";

export type BrowserScanKind = "ipa" | "apk" | "aab" | "zip" | "pkg";

export function kindOf(filename: string): BrowserScanKind | null {
  const m = filename.toLowerCase().match(/\.(ipa|apk|aab|zip|pkg)$/);
  return (m?.[1] as BrowserScanKind | undefined) ?? null;
}

/** Parse and check one built app. `filename` becomes the report's root (never a local path). */
export function scanBytes(bytes: Uint8Array, filename: string, opts: { distribution?: MacDistribution; now?: Date } = {}): ScanReport[] {
  const kind = kindOf(filename);
  if (!kind) throw new Error("Choose an .ipa, .apk, .aab, a zipped Mac app (.zip) or a .pkg file.");
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const root = filename.slice(0, 200);
  const facts =
    kind === "pkg" ? parsePkg(root, { distribution: opts.distribution, buf })
    : kind === "ipa" ? [parseIpa(root, new ZipArchive(buf))]
    : kind === "apk" ? [parseApk(root, new ZipArchive(buf))]
    : kind === "aab" ? [parseAab(root, new ZipArchive(buf))]
    : [parseZip(root, opts.distribution, new ZipArchive(buf))];
  return facts.map((f) => runRules(f, { now: opts.now }));
}
