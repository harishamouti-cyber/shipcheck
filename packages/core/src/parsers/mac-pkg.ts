import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { AppFacts, MacDistribution, MacFacts } from "../types.js";
import { MemoryBundleFS } from "../util/bundle-fs.js";
import { XarArchive, parseCpio, type CpioEntry } from "../util/xar.js";
import { findAppBundles, parseMacApp } from "./mac-app.js";

/**
 * Parse a macOS .pkg: a flat component package (Payload at the top) or a product archive
 * (Distribution + one or more "<name>.pkg/" folders). Each Payload is a gzip-compressed cpio
 * archive of the files to install; the app inside is parsed like any .app bundle.
 */
export function parsePkg(path: string, opts: { distribution?: MacDistribution; buf?: Buffer } = {}): AppFacts[] {
  const xar = new XarArchive(opts.buf ?? readFileSync(path));
  const payloads = xar.files.filter((f) => /(^|\/)Payload$/.test(f.path) && f.type === "file").map((f) => f.path);
  if (!payloads.length) throw new Error("This .pkg has no Payload (it may be a metapackage or a receipt-only package)");
  const hasScripts = xar.files.some((f) => /(^|\/)Scripts$/.test(f.path));
  const installer: MacFacts["installer"] = {
    file: "installer package",
    signed: !!xar.signature,
    authority: xar.signature?.authority,
    certKind: xar.signature?.certKind,
    secureTimestamp: xar.signature?.secureTimestamp,
    hasScripts,
  };

  const notAudited: string[] = [];
  const entries: CpioEntry[] = [];
  for (const p of payloads) {
    let raw: Buffer;
    try {
      raw = xar.read(p);
    } catch (e) {
      notAudited.push(`${p} couldn't be read: ${(e as Error).message}.`);
      continue;
    }
    let cpio: Buffer;
    if (raw[0] === 0x1f && raw[1] === 0x8b) cpio = gunzipSync(raw);
    else if (raw.subarray(0, 6).toString("latin1").startsWith("0707")) cpio = raw;
    else {
      const kind = raw.subarray(0, 4).toString("latin1") === "pbzx" ? "pbzx (LZMA)" : raw.subarray(0, 3).toString("latin1") === "BZh" ? "bzip2" : "an unknown format";
      notAudited.push(`${p} is compressed with ${kind}, which Okayed can't unpack yet. Scan the .app instead.`);
      continue;
    }
    entries.push(...parseCpio(cpio));
  }
  const fs = new MemoryBundleFS(entries);
  const apps = findAppBundles(fs);
  if (!apps.length) {
    if (notAudited.length) throw new Error(notAudited.join(" "));
    throw new Error("No .app bundle was found in this installer package");
  }
  if (apps.length > 1) notAudited.push(`The package installs ${apps.length} apps; only ${apps[0]} was checked.`);
  return [parseMacApp(fs, apps[0]!, { root: path, inputKind: "pkg", distribution: opts.distribution, notAudited, installer })];
}
