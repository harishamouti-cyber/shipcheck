import { posix } from "node:path";
import type { AppFacts, CodeUsage, DetectedSdk, Evidence, Framework, MacCode, MacDistribution, MacFacts, PrivacyManifest, Signal } from "../types.js";
import type { BundleFS } from "../util/bundle-fs.js";
import { parsePlist } from "../util/plist.js";
import { isMachO, parseMachO, primarySlice } from "../util/macho.js";
import { protectedResourcesFor } from "../knowledge/ios-resources.js";
import { AUTO_UPDATERS, SANDBOX } from "../knowledge/mac.js";
import { findSignatureByFramework, findSignatureByNpm } from "../sdk-signatures.js";
import { AsarArchive } from "../util/asar.js";
import { printableStrings, scanSignals, type TextSource } from "./app-code.js";
import { scanBinary } from "./scan-code.js";
import { chooseDistribution, temporaryExceptions } from "./mac-common.js";
import { emptyMacSignals, scanMacText } from "./mac-signals.js";

/** "X.app" bundles that aren't inside another .app, shortest path first. */
export function findAppBundles(fs: BundleFS): string[] {
  const roots = new Set<string>();
  for (const f of fs.files) {
    const m = f.match(/^(.*?[^/]+\.app)\/Contents\/Info\.plist$/);
    if (m && !/\.app\//.test(m[1]!)) roots.add(m[1]!);
  }
  return [...roots].sort((a, b) => a.length - b.length);
}

const RESOURCE_EXT = /\.(png|jpe?g|gif|icns|ico|tiff?|heic|car|nib|storyboardc|strings|stringsdict|plist|json|txt|md|html?|css|js|mjs|map|svg|pdf|mp3|mp4|mov|wav|m4a|aiff?|caf|ttf|otf|woff2?|xcprivacy|sig|asar|pak|dat|bin|db|sqlite|xml|yml|yaml|lproj|mom|omo|momd|cer|der|pem|metallib|lua|py|rb|sh|h|swiftmodule|swiftdoc|modulemap|tbd|a|o|zip|gz|tar)$/i;

export type MacAppOptions = { root: string; inputKind: "mac-app" | "pkg"; distribution?: MacDistribution; notAudited?: string[]; installer?: MacFacts["installer"] };

/**
 * Parse a built macOS app. Entitlements, team IDs, hardened runtime and certificates come from
 * the embedded code signatures (pure TypeScript, no `codesign`), for the app and every nested
 * helper, XPC service, login item, extension and framework.
 */
export function parseMacApp(fs: BundleFS, app: string, opts: MacAppOptions): AppFacts {
  const C = `${app}/Contents/`;
  const notAudited: string[] = [...(opts.notAudited ?? []), "Binary symbol matches show an API is referenced, not that the code path runs, so they are reported as 'likely'."];
  // A zip made without symlinks repeats framework files under Versions/Current; keep the real version only.
  const files = fs.files.filter((f) => f.startsWith(C) && !/\.framework\/Versions\/Current\//.test(f));
  const has = new Set(files);
  const infoPath = `${C}Info.plist`;
  const infoPlist = parsePlist(fs.read(infoPath) ?? Buffer.alloc(0)) ?? {};
  if (!Object.keys(infoPlist).length) throw new Error(`Not a macOS app bundle: ${infoPath} is missing or unreadable`);
  const exe = typeof infoPlist.CFBundleExecutable === "string" ? infoPlist.CFBundleExecutable : undefined;
  const exePath = exe ? `${C}MacOS/${exe}` : undefined;
  const mainBin = exePath && has.has(exePath) ? fs.read(exePath) : undefined;
  if (!exePath || !mainBin) throw new Error("The app's main executable (Contents/MacOS/<CFBundleExecutable>) is missing");

  // ---- every piece of code: main, nested bundles, helper tools, frameworks
  const code: MacCode[] = [];
  const binaries = new Map<string, Buffer>([[exePath, mainBin]]);
  const addCode = (path: string, role: MacCode["role"], bin: Buffer, bundleId?: string) => {
    const m = parseMachO(bin);
    const s = m ? primarySlice(m) : undefined;
    const sig = s?.signature;
    const signed = !!sig && !sig.linkerSigned;
    const executable = role !== "framework" && (s?.fileType ?? "execute") === "execute";
    code.push({
      path, role: executable || role === "main" ? role : "framework", bundleId, executable: role === "main" || executable,
      evidence: { file: path, detail: "embedded code signature" },
      signed, adhoc: sig ? sig.adhoc || sig.linkerSigned : undefined, teamId: sig?.teamId, authority: sig?.authority, certKind: sig?.certKind,
      secureTimestamp: sig?.secureTimestamp, hardenedRuntime: sig?.hardenedRuntime,
      entitlements: sig ? sig.entitlements : undefined, entitlementsBinaryPlist: sig?.entitlementsBinaryPlist, sdk: s?.sdk, minOS: s?.minOS, platform: s?.platform,
    });
  };
  addCode(exePath, "main", mainBin, str(infoPlist.CFBundleIdentifier));

  const nestedExes = new Set<string>();
  for (const f of files) {
    const m = f.match(/^(.+\.(app|xpc|appex|systemextension))\/Contents\/Info\.plist$/);
    if (!m || m[1] === app) continue;
    const b = m[1]!;
    const plist = parsePlist(fs.read(f) ?? Buffer.alloc(0)) ?? {};
    const e = str(plist.CFBundleExecutable);
    const p = e ? `${b}/Contents/MacOS/${e}` : undefined;
    if (!p || !has.has(p)) continue;
    const inner = b.slice(C.length);
    const role: MacCode["role"] =
      m[2] === "xpc" ? "xpc-service" : m[2] === "appex" ? "app-extension" : m[2] === "systemextension" ? "system-extension"
      : /^Library\/LoginItems\//.test(inner) ? "login-item" : "helper-app";
    const bin = fs.read(p);
    if (!bin) continue;
    nestedExes.add(p);
    binaries.set(p, bin);
    addCode(p, role, bin, str(plist.CFBundleIdentifier));
  }
  let machoCount = 0;
  for (const f of files) {
    if (f === exePath || nestedExes.has(f) || machoCount > 600) continue;
    const base = posix.basename(f);
    if (RESOURCE_EXT.test(base) || /\.lproj\//.test(f) || /\/_CodeSignature\//.test(f)) continue;
    if (base.includes(".") && !/\.(dylib|so|node|bundle|plugin)$/.test(base)) continue;
    if ((fs.size(f) ?? 0) < 4096) continue;
    const head = fs.head(f, 8);
    if (!head || !isMachO(head)) continue;
    machoCount++;
    const bin = fs.read(f);
    if (!bin) continue;
    const inner = f.slice(C.length);
    const inFramework = /\.framework\//.test(inner);
    const role: MacCode["role"] = /^Library\/LaunchServices\//.test(inner) ? "privileged-helper" : "helper-tool";
    addCode(f, role, bin);
    if (code[code.length - 1]!.executable && !inFramework) binaries.set(f, bin);
  }

  const main = code[0]!;
  const entitlements = main.entitlements ?? {};
  if (!main.signed) notAudited.push("The main executable isn't signed (or only linker-signed), so its entitlements are unknown. Scan the build you export for upload or notarization.");
  if (main.certKind === "development" || main.adhoc) notAudited.push("This build is signed for development, not distribution. Scan the copy you export from Xcode (Organizer > Distribute App).");

  // ---- privacy manifests and SDKs (Contents/Resources, Frameworks/X.framework/Versions/A/Resources)
  const privacyManifests = files
    .filter((f) => f.endsWith(".xcprivacy"))
    .map((f) => {
      const inner = f.slice(C.length);
      const fw = inner.match(/Frameworks\/([^/]+)\.framework\//);
      const bundle = inner.match(/^Resources\/([^/]+)\.bundle\//);
      const nested = inner.match(/([^/]+)\.(?:app|xpc|appex)\//);
      const owner = fw ? fw[1]! : bundle ? bundle[1]!.replace(/_Privacy$|Privacy$/, "") : nested ? nested[1]! : inner === "Resources/PrivacyInfo.xcprivacy" ? "app" : inner.split("/")[0]!;
      return { path: f, owner, data: (parsePlist(fs.read(f) ?? Buffer.alloc(0)) ?? {}) as PrivacyManifest, inBuild: true };
    });
  const withManifest = new Set(privacyManifests.map((m) => m.owner.toLowerCase()));
  const frameworkNames = new Set<string>();
  const bundleNames = new Set<string>();
  for (const f of files) {
    const fw = f.slice(C.length).match(/^Frameworks\/([^/]+)\.framework\//);
    if (fw) frameworkNames.add(fw[1]!);
    const b = f.slice(C.length).match(/^Resources\/([^/]+)\.bundle\//);
    if (b) bundleNames.add(b[1]!);
  }
  const linkedSdks: DetectedSdk[] = [];
  for (const name of frameworkNames) {
    linkedSdks.push({ id: findSignatureByFramework(name)?.id ?? name, name, via: "framework", evidence: { file: `${C}Frameworks/${name}.framework`, detail: `${name}.framework` }, filesAvailable: true, hasPrivacyManifest: withManifest.has(name.toLowerCase()) });
  }
  for (const b of bundleNames) {
    const name = b.replace(/_Privacy$|Privacy$/, "");
    if (frameworkNames.has(name)) continue;
    linkedSdks.push({ id: findSignatureByFramework(name)?.id ?? name, name, via: "bundle", evidence: { file: `${C}Resources/${b}.bundle`, detail: `${b}.bundle` }, filesAvailable: true, hasPrivacyManifest: withManifest.has(name.toLowerCase()) || withManifest.has(b.toLowerCase()) });
  }

  // ---- framework of the built app
  let framework: Framework = "native";
  let frameworkEvidence: Evidence | undefined;
  if (frameworkNames.has("FlutterMacOS")) {
    framework = "flutter";
    frameworkEvidence = { file: `${C}Frameworks/FlutterMacOS.framework`, detail: "Flutter engine" };
  } else if (has.has(`${C}Resources/main.jsbundle`) || frameworkNames.has("React") || frameworkNames.has("hermes")) {
    framework = "react-native";
    frameworkEvidence = { file: `${C}Resources/main.jsbundle`, detail: "React Native macOS" };
  } else if (frameworkNames.has("Electron Framework")) {
    framework = "unknown";
    frameworkEvidence = { file: `${C}Frameworks/Electron Framework.framework`, detail: "Electron" };
  }
  const electron = framework === "unknown" && frameworkEvidence?.detail === "Electron" ? readElectron(fs, `${C}Resources/app.asar`) : undefined;
  if (frameworkEvidence?.detail === "Electron") {
    if (!electron) notAudited.push("Electron app: no readable Contents/Resources/app.asar, so its JavaScript wasn't searched.");
    else {
      for (const d of electron.deps) if (!linkedSdks.some((s) => s.name === d.name)) linkedSdks.push(d);
      if (electron.truncated) notAudited.push("Electron app: only the first 32 MB of its own JavaScript were searched.");
    }
  }

  // ---- text to search: app and helper binaries, UI strings, Dart / JS bundles
  const texts: TextSource[] = [];
  const searched: string[] = [];
  let budget = 96 * 1024 * 1024;
  const addText = (file: string, label: string, text: string) => {
    if (budget <= 0) return;
    budget -= text.length;
    texts.push({ file, text, lines: false, code: false });
    if (!searched.includes(label)) searched.push(label);
  };
  for (const [p, bin] of binaries) addText(p, "app binary strings", printableStrings(bin, 6, budget));
  const dartApp = `${C}Frameworks/App.framework/Versions/A/App`;
  if (has.has(dartApp)) addText(dartApp, "Dart AOT strings", printableStrings(fs.read(dartApp)!, 6, budget));
  if (has.has(`${C}Resources/main.jsbundle`)) addText(`${C}Resources/main.jsbundle`, "JS bundle", printableStrings(fs.read(`${C}Resources/main.jsbundle`)!, 6, budget));
  for (const f of files) {
    if (texts.length > 80) break;
    if (/^Resources\/[^/]+\.lproj\/[^/]+\.strings$/.test(f.slice(C.length))) addText(f, "UI strings", decodeStrings(fs.read(f)));
  }
  const jsTexts = electron?.texts ?? [];
  if (jsTexts.length) searched.push("Electron JavaScript (app.asar)");
  const signals = scanSignals([...texts, ...jsTexts], linkedSdks, { searched, entitlements, binary: true });
  const mac = scanMacText(texts.filter((t) => t.file !== dartApp && !t.file.endsWith("main.jsbundle")), emptyMacSignals(), { binary: true });
  // The Electron app's own JavaScript is code: search it with the source patterns (JS variants included).
  if (jsTexts.length) scanMacText(jsTexts, mac);
  for (const d of electron?.deps ?? []) {
    const u = AUTO_UPDATERS.find((x) => x.deps.test(d.name));
    if (u) mac.autoUpdaters.push({ id: u.id, name: u.name, via: "dependency", evidence: d.evidence });
  }

  const usesProtectedResources: CodeUsage[] = scanBinary(mainBin, exePath, protectedResourcesFor(main.platform === "maccatalyst" ? "ios" : "macos").map((r) => ({ key: r.id, symbols: r.binarySymbols })));

  // ---- updaters bundled as frameworks or configured in Info.plist
  for (const u of AUTO_UPDATERS) {
    const fw = [...frameworkNames].find((n) => u.frameworks.test(n));
    if (fw) mac.autoUpdaters.unshift({ id: u.id, name: u.name, via: "binary", evidence: { file: `${C}Frameworks/${fw}.framework`, detail: `${fw}.framework is bundled` } });
    const key = u.plistKeys.find((k) => k in infoPlist);
    if (key) mac.autoUpdaters.push({ id: u.id, name: u.name, via: "config", evidence: { file: infoPath, detail: `Info.plist ${key}` } });
  }
  for (const c of code) if (c.role === "login-item") mac.loginItems.push({ id: "login-item-bundle", name: "login item helper app", via: "binary", evidence: { file: c.path.replace(/\/Contents\/MacOS\/.*$/, ""), detail: "Contents/Library/LoginItems" } });

  // ---- installers, kexts, privileged helpers, launch daemons inside the bundle
  const bundledInstallers: MacFacts["bundledInstallers"] = [];
  const seen = new Set<string>();
  for (const f of files) {
    const inner = f.slice(C.length);
    const kext = f.match(/^(.*?[^/]+\.kext)\//)?.[1];
    const pkg = /\.m?pkg$/i.test(f) ? f : f.match(/^(.*?[^/]+\.m?pkg)\//i)?.[1];
    const item = kext ? { kind: "kext" as const, file: kext } : pkg ? { kind: "installer" as const, file: pkg }
      : /^Library\/LaunchServices\/[^/]+$/.test(inner) ? { kind: "privileged-helper" as const, file: f }
      : /^Library\/LaunchDaemons\/[^/]+\.plist$/.test(inner) ? { kind: "launch-daemon" as const, file: f } : undefined;
    if (item && !seen.has(item.file)) {
      seen.add(item.file);
      bundledInstallers.push({ kind: item.kind, evidence: { file: item.file, detail: "inside the app bundle" } });
    }
  }
  if (infoPlist.SMPrivilegedExecutables) bundledInstallers.push({ kind: "privileged-helper", evidence: { file: infoPath, detail: "Info.plist SMPrivilegedExecutables (SMJobBless)" } });

  const tempExceptions = code.flatMap((c) => temporaryExceptions(c.entitlements).map((key) => ({ key, path: c.path, evidence: { file: c.path, detail: key } })));
  const macos: MacFacts = {
    ...chooseDistribution(opts.distribution, main.certKind),
    builtBinary: true,
    catalyst: main.platform === "maccatalyst" || undefined,
    sandboxEnabled: main.signed ? entitlements[SANDBOX] === true : undefined,
    entitlementsEvidence: { file: exePath, detail: "embedded code signature" },
    temporaryExceptionEntitlements: tempExceptions,
    hardenedRuntime: main.signed ? main.hardenedRuntime : undefined,
    code,
    embeddedHelpers: code.filter((c) => c.role !== "main" && c.executable).map((c) => c.path),
    bundledInstallers,
    bundlesInstallersOrKexts: bundledInstallers.length > 0,
    ...mac,
    downloadsExecutableCode: mac.codeExecution.length > 0,
    screenshots: [],
    stapled: has.has(`${C}CodeResources`),
    installer: opts.installer,
  };

  return {
    platform: "macos",
    inputKind: opts.inputKind,
    framework,
    frameworkEvidence,
    signals,
    root: opts.root,
    bundleId: str(infoPlist.CFBundleIdentifier),
    version: str(infoPlist.CFBundleShortVersionString),
    notAudited,
    listing: [],
    ios: { infoPlist, infoPlistPath: infoPath, privacyManifests, linkedSdks, entitlements, usesRequiredReasonApis: [], usesProtectedResources },
    macos,
  };
}

function str(v: unknown): string | undefined {
  return typeof v === "string" ? v : undefined;
}

/** .strings files are UTF-16 text, UTF-8 text, or a binary plist (compiled by Xcode). */
function decodeStrings(buf: Buffer | undefined): string {
  if (!buf) return "";
  if (buf.subarray(0, 6).toString("latin1") === "bplist") {
    const p = parsePlist(buf);
    return p ? Object.entries(p).map(([k, v]) => `"${k}" = "${String(v)}";`).join("\n") : "";
  }
  if ((buf[0] === 0xff && buf[1] === 0xfe) || (buf.length > 1 && buf[1] === 0)) return buf.toString("utf16le");
  if (buf[0] === 0xfe && buf[1] === 0xff) return Buffer.from(buf).swap16().toString("utf16le");
  return buf.toString("utf8");
}

export type { Signal };

const JS_FILE = /\.(?:c|m)?js$/;

/**
 * The app's own JavaScript (outside node_modules) and its npm dependencies, from app.asar.
 * Dependencies come from the bundled package.json plus node_modules folder names.
 */
function readElectron(fs: BundleFS, asarPath: string): { texts: TextSource[]; deps: DetectedSdk[]; truncated: boolean } | undefined {
  const buf = fs.read(asarPath);
  if (!buf) return undefined;
  let asar: AsarArchive;
  try {
    asar = new AsarArchive(buf);
  } catch {
    return undefined;
  }
  const texts: TextSource[] = [];
  let budget = 32 * 1024 * 1024;
  let truncated = false;
  for (const f of asar.files) {
    if (!JS_FILE.test(f.path) || /(^|\/)node_modules\//.test(f.path) || /\.(?:min\.)?map$/.test(f.path)) continue;
    if (f.size > budget) { truncated = true; continue; }
    const data = asar.read(f);
    if (!data) continue;
    budget -= f.size;
    texts.push({ file: `${asarPath}:${f.path}`, text: data.toString("utf8"), lines: true, code: true });
  }
  const names = new Set<string>();
  const pkg = asar.files.find((f) => f.path === "package.json");
  const pkgData = pkg ? asar.read(pkg) : undefined;
  if (pkgData) {
    try {
      const j = JSON.parse(pkgData.toString("utf8")) as { dependencies?: Record<string, string> };
      for (const n of Object.keys(j.dependencies ?? {})) names.add(n);
    } catch {
      /* ignore */
    }
  }
  for (const f of asar.files) {
    const m = f.path.match(/^node_modules\/((?:@[^/]+\/)?[^/]+)\/package\.json$/);
    if (m) names.add(m[1]!);
  }
  const deps: DetectedSdk[] = [...names].sort().map((name) => ({
    id: findSignatureByNpm(name)?.id ?? name, name, via: "npm", evidence: { file: asarPath, detail: name }, filesAvailable: false,
  }));
  return { texts, deps, truncated };
}
