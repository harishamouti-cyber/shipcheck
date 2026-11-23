import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { MacDistribution, MacFacts } from "../types.js";
import { BUILD_SETTING_ENTITLEMENTS, SANDBOX, TEMP_EXCEPTION_PREFIX } from "../knowledge/mac.js";
import { exists, readText, rel, walk } from "../util/fs.js";

/** Entitlements Xcode adds at signing time from the "App Sandbox" / resource build settings (Xcode 15+). */
export function entitlementsFromBuildSettings(settings: Record<string, string>, resolve: (v: string | undefined) => string | undefined = (v) => v): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const val = (k: string) => (resolve(settings[k]) ?? "").trim();
  const yes = (k: string) => /^(YES|true)$/i.test(val(k));
  if (yes("ENABLE_APP_SANDBOX")) out[SANDBOX] = true;
  for (const [setting, ents] of Object.entries(BUILD_SETTING_ENTITLEMENTS)) if (yes(setting)) for (const e of ents) out[e] = true;
  const files: Record<string, string> = {
    ENABLE_USER_SELECTED_FILES: "com.apple.security.files.user-selected",
    ENABLE_FILE_ACCESS_DOWNLOADS_FOLDER: "com.apple.security.files.downloads",
    ENABLE_FILE_ACCESS_PICTURE_FOLDER: "com.apple.security.assets.pictures",
    ENABLE_FILE_ACCESS_MUSIC_FOLDER: "com.apple.security.assets.music",
    ENABLE_FILE_ACCESS_MOVIES_FOLDER: "com.apple.security.assets.movies",
  };
  for (const [setting, prefix] of Object.entries(files)) {
    const v = val(setting).toLowerCase().replace(/[^a-z]/g, "");
    if (v === "readonly") out[`${prefix}.read-only`] = true;
    else if (v === "readwrite") out[`${prefix}.read-write`] = true;
  }
  return out;
}

export function temporaryExceptions(ents: Record<string, unknown> | undefined): string[] {
  return Object.keys(ents ?? {}).filter((k) => k.startsWith(TEMP_EXCEPTION_PREFIX) && ents![k] !== false);
}

/**
 * Distribution mode: an explicit option (CLI flag, dashboard choice, .shipcheck/config.json) wins,
 * then the signing certificate of a built app (Developer ID = direct download), then the Mac App Store.
 */
export function chooseDistribution(option: MacDistribution | undefined, certKind?: string): { distribution: MacDistribution; distributionSource: MacFacts["distributionSource"] } {
  if (option) return { distribution: option, distributionSource: "option" };
  if (certKind === "developer-id") return { distribution: "direct", distributionSource: "signature" };
  if (certKind === "app-store-resigned" || certKind === "apple-distribution" || certKind === "mac-app-distribution") return { distribution: "app-store", distributionSource: "signature" };
  return { distribution: "app-store", distributionSource: "default" };
}

/** `.shipcheck/config.json` → `{ "distribution": "direct" }` for apps shipped outside the Mac App Store. */
export function readDistributionConfig(dir: string): MacDistribution | undefined {
  const text = readText(join(dir, ".shipcheck", "config.json"));
  if (!text) return undefined;
  try {
    const d = (JSON.parse(text) as { distribution?: string; macos?: { distribution?: string } });
    const v = d.macos?.distribution ?? d.distribution;
    return v === "direct" || v === "app-store" ? v : undefined;
  } catch {
    return undefined;
  }
}

/** Width/height of a PNG or JPEG from its header. */
export function imageSize(b: Buffer): { width: number; height: number } | undefined {
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    let p = 2;
    while (p + 9 < b.length) {
      if (b[p] !== 0xff) return undefined;
      const marker = b[p + 1]!;
      const len = b.readUInt16BE(p + 2);
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { height: b.readUInt16BE(p + 5), width: b.readUInt16BE(p + 7) };
      p += 2 + len;
    }
  }
  return undefined;
}

/** fastlane/screenshots/<locale>/*.png|jpg (fastlane deliver's layout). */
export function readScreenshots(root: string, dirs: string[]): MacFacts["screenshots"] {
  for (const d of dirs) {
    const shots = join(d, "fastlane", "screenshots");
    if (!exists(shots)) continue;
    const out: MacFacts["screenshots"] = [];
    for (const f of walk(shots, { exts: [".png", ".jpg", ".jpeg"], skipDirs: new Set(), maxSize: 64 * 1024 * 1024 })) {
      let head: Buffer;
      try {
        head = readFileSync(f).subarray(0, 256 * 1024);
      } catch {
        continue;
      }
      out.push({ file: rel(root, f), ...imageSize(head) });
    }
    return out;
  }
  return [];
}
