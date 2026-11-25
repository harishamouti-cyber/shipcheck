import { join } from "node:path";
import type { DetectedSdk, Evidence, MacCode, MacDistribution, MacFacts, Signal } from "../types.js";
import { exists, lineOf, readText, rel } from "../util/fs.js";
import { parsePlist } from "../util/plist.js";
import { AUTO_UPDATERS, SANDBOX } from "../knowledge/mac.js";
import { parseTargets, type PbxTarget } from "./pbxproj.js";
import { chooseDistribution, entitlementsFromBuildSettings, readScreenshots, temporaryExceptions } from "./mac-common.js";
import { emptyMacSignals, scanMacText } from "./mac-signals.js";
import type { TextSource } from "./app-code.js";

const ROLE_BY_TYPE: Record<string, MacCode["role"]> = {
  "com.apple.product-type.application": "helper-app",
  "com.apple.product-type.xpc-service": "xpc-service",
  "com.apple.product-type.tool": "helper-tool",
  "com.apple.product-type.app-extension": "app-extension",
  "com.apple.product-type.extensionkit-extension": "app-extension",
  "com.apple.product-type.system-extension": "system-extension",
  "com.apple.product-type.driver-extension": "system-extension",
  "com.apple.product-type.framework": "framework",
  "com.apple.product-type.library.dynamic": "framework",
  "com.apple.product-type.bundle": "framework",
};

export function isMacTarget(t: Pick<PbxTarget, "settings" | "resolve">): boolean {
  const sdk = t.resolve(t.settings.SDKROOT) ?? "";
  const supported = t.resolve(t.settings.SUPPORTED_PLATFORMS) ?? "";
  return sdk === "macosx" || /\bmacosx\b/.test(supported) || isCatalyst(t);
}

/** An iOS target with "Mac (Mac Catalyst)" turned on: it also ships to the Mac App Store. */
export function isCatalyst(t: Pick<PbxTarget, "settings" | "resolve">): boolean {
  return /^YES$/i.test(t.resolve(t.settings.SUPPORTS_MACCATALYST) ?? "") && (t.resolve(t.settings.SDKROOT) ?? "") !== "macosx";
}

/** The target as Xcode builds it for the Mac: `KEY[sdk=macosx*]` settings override `KEY`. */
function forMac(t: PbxTarget): PbxTarget {
  const settings = { ...t.settings };
  for (const [k, v] of Object.entries(t.settings)) {
    const m = k.match(/^(\w+)\[sdk=macosx[^\]]*\]$/);
    if (m) settings[m[1]!] = v;
  }
  return { ...t, settings };
}

/** Which platforms the main app target of an Xcode project builds for. */
export function xcodePlatforms(pbx: string, iosDir: string): ("ios" | "macos")[] {
  const apps = parseTargets(pbx, iosDir).filter((t) => t.productType === "com.apple.product-type.application");
  const out = new Set<"ios" | "macos">();
  for (const t of apps) {
    const sdk = t.resolve(t.settings.SDKROOT) ?? "";
    const supported = t.resolve(t.settings.SUPPORTED_PLATFORMS) ?? "";
    if (isMacTarget(t)) out.add("macos");
    if (isCatalyst(t)) out.add("ios");
    if (sdk === "iphoneos" || /\biphoneos\b/.test(supported) || (!sdk && !supported)) out.add("ios");
  }
  return out.size ? (["ios", "macos"] as const).filter((p) => out.has(p)) : ["ios"];
}

/**
 * Mac facts for an Xcode project: each macOS target's entitlements (its .entitlements file plus
 * the Xcode 15+ sandbox / resource build settings), hardened runtime, team, plus the behaviour
 * found in the Swift / Obj-C sources and dependencies.
 */
export function macProjectFacts(args: {
  root: string;
  iosDir: string;
  pbx: string;
  pbxPath: string;
  bundleId?: string;
  infoPlist: Record<string, unknown>;
  infoPlistPath?: string;
  linkedSdks: DetectedSdk[];
  texts: TextSource[];
  distribution?: MacDistribution;
}): { macos: MacFacts; entitlements: Record<string, unknown> } {
  const { root, iosDir, pbx, pbxPath } = args;
  const targets = parseTargets(pbx, iosDir).map(forMac).filter((t) => isMacTarget(t) && (ROLE_BY_TYPE[t.productType] !== undefined || t.productType === "com.apple.product-type.kernel-extension"));
  const apps = targets.filter((t) => t.productType === "com.apple.product-type.application");
  const main = apps.find((t) => t.resolve(t.settings.PRODUCT_BUNDLE_IDENTIFIER) === args.bundleId) ?? apps.find((t) => !/helper|launcher|login/i.test(t.name)) ?? apps[0];
  const pbxRel = rel(root, pbxPath);
  const settingEvidence = (key: string): Evidence => {
    const i = pbx.indexOf(key);
    return { file: pbxRel, line: i >= 0 ? lineOf(pbx, i) : undefined, detail: key };
  };

  const code: MacCode[] = [];
  const bundledInstallers: MacFacts["bundledInstallers"] = [];
  let mainEnts: Record<string, unknown> = {};
  let mainEvidence: Evidence | undefined;
  for (const t of targets) {
    if (t.productType === "com.apple.product-type.kernel-extension") {
      bundledInstallers.push({ kind: "kext", evidence: { file: pbxRel, detail: `target ${t.name} builds a kernel extension` } });
      continue;
    }
    let role = ROLE_BY_TYPE[t.productType]!;
    if (t === main) role = "main";
    else if (role === "helper-app" && /launcher|login.?(item|helper)|autostart/i.test(`${t.name} ${t.settings.PRODUCT_BUNDLE_IDENTIFIER ?? ""}`)) role = "login-item";
    const executable = role !== "framework";
    const entFile = t.resolve(t.settings.CODE_SIGN_ENTITLEMENTS)?.replace(/^\$[({]SRCROOT[)}]\/?/, "").replace(/^\.\//, "");
    const entAbs = entFile ? join(iosDir, entFile) : undefined;
    const entText = entAbs && exists(entAbs) ? readText(entAbs) : undefined;
    const fromFile = (entText && parsePlist(Buffer.from(entText))) || {};
    const fromSettings = entitlementsFromBuildSettings(t.settings, t.resolve);
    const entitlements = executable ? { ...fromSettings, ...fromFile } : undefined;
    const evidence: Evidence = entText
      ? { file: rel(root, entAbs!), detail: `${t.name} entitlements` }
      : fromSettings[SANDBOX] ? settingEvidence("ENABLE_APP_SANDBOX") : { file: pbxRel, detail: `target ${t.name}` };
    const flags = t.resolve(t.settings.OTHER_CODE_SIGN_FLAGS) ?? "";
    code.push({
      path: t.name,
      role,
      bundleId: t.resolve(t.settings.PRODUCT_BUNDLE_IDENTIFIER),
      executable,
      evidence,
      // "$(DEVELOPMENT_TEAM)" left unresolved means it comes from an xcconfig we can't see: unknown, not different.
      teamId: (t.resolve(t.settings.DEVELOPMENT_TEAM) || undefined)?.replace(/^.*\$[({].*$/, "") || undefined,
      hardenedRuntime: /^YES$/i.test(t.resolve(t.settings.ENABLE_HARDENED_RUNTIME) ?? "") || /(--options[= ]|-o\s*)\S*runtime/.test(flags),
      entitlements,
    });
    if (t === main) {
      mainEnts = entitlements ?? {};
      mainEvidence = evidence;
    }
  }
  if (!main) code.unshift({ path: "app", role: "main", executable: true, evidence: { file: pbxRel }, entitlements: {} });
  const mainCode = code.find((c) => c.role === "main")!;
  if (mainCode !== code[0]) code.splice(code.indexOf(mainCode), 1), code.unshift(mainCode);

  // ---- behaviour in the sources
  const sig = scanMacText(args.texts.filter((t) => t.code || /\.(strings|xcstrings|storyboard|xib)$/.test(t.file)), emptyMacSignals());
  for (const u of AUTO_UPDATERS) {
    const dep = args.linkedSdks.find((d) => u.deps.test(d.name));
    if (dep) sig.autoUpdaters.unshift({ id: u.id, name: u.name, via: "dependency", evidence: dep.evidence });
    const key = u.plistKeys.find((k) => k in args.infoPlist);
    if (key) sig.autoUpdaters.push({ id: u.id, name: u.name, via: "config", evidence: { file: args.infoPlistPath, detail: `Info.plist ${key}` } });
  }
  const cart = readText(join(iosDir, "Cartfile.resolved")) ?? readText(join(root, "Cartfile.resolved"));
  const cartHit = cart?.match(/^github "sparkle-project\/Sparkle".*$/m);
  if (cartHit) sig.autoUpdaters.unshift({ id: "sparkle", name: "Sparkle", via: "dependency", evidence: { file: "Cartfile.resolved", line: lineOf(cart!, cartHit.index!), detail: cartHit[0] } });
  for (const d of args.linkedSdks) {
    if (/^LaunchAtLogin(-Modern|-Legacy)?$/i.test(d.name)) {
      sig.loginItems.push({ id: "LaunchAtLogin", name: "LaunchAtLogin package (uses SMAppService)", via: "dependency", evidence: d.evidence } as Signal);
    }
  }
  for (const c of code) if (c.role === "login-item") sig.loginItems.push({ id: "login-item-bundle", name: "login item helper target", via: "config", evidence: c.evidence });

  const catalyst = !!main && isCatalyst(main);
  const tempExceptions = code.flatMap((c) => temporaryExceptions(c.entitlements).map((key) => ({ key, path: c.path, evidence: { ...c.evidence, detail: key } })));
  const macos: MacFacts = {
    ...chooseDistribution(args.distribution),
    builtBinary: false,
    catalyst: catalyst || undefined,
    sandboxEnabled: mainEnts[SANDBOX] === true,
    entitlementsEvidence: mainEvidence,
    temporaryExceptionEntitlements: tempExceptions,
    hardenedRuntime: mainCode.hardenedRuntime,
    code,
    embeddedHelpers: code.filter((c) => c.role !== "main" && c.executable).map((c) => c.path),
    bundledInstallers,
    bundlesInstallersOrKexts: bundledInstallers.length > 0,
    ...sig,
    downloadsExecutableCode: sig.codeExecution.length > 0,
    screenshots: readScreenshots(root, [iosDir, root]),
  };
  return { macos, entitlements: mainEnts };
}

/** Signs that a Mac project ships outside the Mac App Store, when nobody told us. */
export function looksDirect(m: MacFacts): string | undefined {
  if (m.distributionSource !== "default" || (m.sandboxEnabled && !m.autoUpdaters.length)) return undefined;
  const why = [m.autoUpdaters.length && m.autoUpdaters[0]!.name, m.installOutsideContainer.some((u) => u.key === "privileged-helper") && "a privileged helper", m.hardenedRuntime && "Hardened Runtime"].filter(Boolean);
  return why.length ? `This Mac app looks like a direct download (${[!m.sandboxEnabled && "no App Sandbox", ...why].filter(Boolean).join(", ")}), but it was checked against Mac App Store rules. If you ship it yourself, run with --outside-store (or set "distribution": "direct" in .okayed/config.json).` : undefined;
}

/** What a project scan can't tell about a Developer ID build. */
export const DIRECT_PROJECT_NOTE = "Developer ID certificate, secure timestamp and notarization are set when you export, so they weren't checked here. Scan the exported .app (or its .zip / .pkg) too.";
