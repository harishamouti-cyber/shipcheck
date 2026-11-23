import type { AppFacts, CodeUsage, DetectedSdk, Evidence, Framework, PrivacyManifest } from "../types.js";
import { printableStrings, scanSignals, type TextSource } from "./app-code.js";
import { ZipArchive } from "../util/zip.js";
import { parsePlist } from "../util/plist.js";
import { IOS_PROTECTED_RESOURCES } from "../knowledge/ios-resources.js";
import { REQUIRED_REASON_CATEGORIES } from "../knowledge/required-reason.js";
import { findSignatureByFramework } from "../sdk-signatures.js";
import { scanBinary } from "./scan-code.js";

/** Parse a built .ipa (zip with Payload/<App>.app/). */
export function parseIpa(path: string, zip = ZipArchive.fromFile(path)): AppFacts {
  const notAudited: string[] = [
    "Statically linked SDKs that ship no resource bundle can't be identified from a compiled binary; scan the project folder too.",
    "Binary symbol matches show an API is referenced, not that the code path runs, so they are reported as 'likely'.",
  ];
  const infoEntry = zip.entries.find((e) => /^Payload\/[^/]+\.app\/Info\.plist$/.test(e.name));
  if (!infoEntry) throw new Error("Not an iOS app archive: Payload/<App>.app/Info.plist not found");
  const appDir = infoEntry.name.slice(0, -"Info.plist".length); // "Payload/X.app/"
  const infoPlist = parsePlist(zip.read(infoEntry)) ?? {};

  // ---- privacy manifests
  const privacyManifests = zip.entries
    .filter((e) => e.name.startsWith(appDir) && e.name.endsWith(".xcprivacy") && !e.name.includes(".appex/"))
    .map((e) => {
      const relPath = e.name.slice(appDir.length);
      const fw = relPath.match(/^Frameworks\/([^/]+)\.framework\//);
      const bundle = relPath.match(/^([^/]+)\.bundle\//);
      const owner = fw ? fw[1]! : bundle ? bundle[1]!.replace(/_Privacy$|Privacy$/, "") : relPath === "PrivacyInfo.xcprivacy" ? "app" : relPath.split("/")[0]!;
      return { path: e.name, owner, data: (parsePlist(zip.read(e)) ?? {}) as PrivacyManifest, inBuild: true };
    });

  // ---- linked SDKs (dynamic frameworks + static SDK resource bundles)
  const linkedSdks: DetectedSdk[] = [];
  const fwNames = new Set<string>();
  const bundleNames = new Set<string>();
  for (const e of zip.entries) {
    if (!e.name.startsWith(appDir)) continue;
    const relPath = e.name.slice(appDir.length);
    const fw = relPath.match(/^Frameworks\/([^/]+)\.framework\//);
    if (fw) fwNames.add(fw[1]!);
    const b = relPath.match(/^([^/]+)\.bundle\//);
    if (b) bundleNames.add(b[1]!);
  }
  const ownersWithManifest = new Set(privacyManifests.map((m) => m.owner.toLowerCase()));
  for (const name of fwNames) {
    linkedSdks.push({
      id: findSignatureByFramework(name)?.id ?? name,
      name,
      via: "framework",
      evidence: { file: `${appDir}Frameworks/${name}.framework`, detail: `${name}.framework` },
      filesAvailable: true,
      hasPrivacyManifest: ownersWithManifest.has(name.toLowerCase()),
    });
  }
  for (const b of bundleNames) {
    const name = b.replace(/_Privacy$|Privacy$/, "");
    if (fwNames.has(name)) continue;
    // Only treat bundles named after a pod as an SDK (e.g. "Alamofire.bundle", "FirebaseCore_Privacy.bundle").
    linkedSdks.push({
      id: findSignatureByFramework(name)?.id ?? name,
      name,
      via: "bundle",
      evidence: { file: `${appDir}${b}.bundle`, detail: `${b}.bundle` },
      filesAvailable: true,
      hasPrivacyManifest: ownersWithManifest.has(name.toLowerCase()),
    });
  }

  // ---- main binary
  const exe = typeof infoPlist.CFBundleExecutable === "string" ? infoPlist.CFBundleExecutable : undefined;
  const exeEntry = exe ? zip.get(appDir + exe) : undefined;
  let usesProtectedResources: CodeUsage[] = [];
  let usesRequiredReasonApis: CodeUsage[] = [];
  let entitlements: Record<string, unknown> = {};
  if (exeEntry) {
    const bin = zip.read(exeEntry);
    usesProtectedResources = scanBinary(bin, exeEntry.name, IOS_PROTECTED_RESOURCES.map((r) => ({ key: r.id, symbols: r.binarySymbols })));
    usesRequiredReasonApis = scanBinary(bin, exeEntry.name, REQUIRED_REASON_CATEGORIES.map((c) => ({ key: c.key, symbols: c.binarySymbols })));
    entitlements = extractEntitlements(bin) ?? {};
  } else {
    notAudited.push("Main executable not found in the IPA; code usage was not scanned.");
  }

  // ---- framework of the built app
  const jsBundle = zip.get(`${appDir}main.jsbundle`);
  const expoMarker = [`${appDir}EXConstants.bundle/app.config`, `${appDir}Expo.plist`, `${appDir}EXUpdates.bundle/app.manifest`].find((n) => zip.has(n));
  let framework: Framework = "native";
  let frameworkEvidence: Evidence | undefined;
  if (fwNames.has("Flutter")) {
    framework = "flutter";
    frameworkEvidence = { file: `${appDir}Frameworks/Flutter.framework`, detail: "Flutter engine" };
  } else if (expoMarker || bundleNames.has("EXConstants")) {
    framework = "expo";
    frameworkEvidence = { file: expoMarker ?? `${appDir}EXConstants.bundle`, detail: "Expo app config" };
  } else if (jsBundle || bundleNames.has("hermes") || fwNames.has("hermes") || fwNames.has("hermesvm") || fwNames.has("React")) {
    framework = "react-native";
    frameworkEvidence = { file: jsBundle?.name ?? `${appDir}Frameworks/hermes.framework`, detail: "React Native" };
  }

  // ---- text to search for account, login and AI signals
  const texts: TextSource[] = [];
  const searched: string[] = [];
  let budget = 96 * 1024 * 1024;
  const addText = (name: string, label: string) => {
    const e = zip.get(name);
    if (!e || budget <= 0) return;
    const t = printableStrings(zip.read(e), 6, budget);
    budget -= t.length;
    texts.push({ file: name, text: t, lines: false, code: false });
    if (!searched.includes(label)) searched.push(label);
  };
  if (exeEntry) addText(exeEntry.name, "app binary strings");
  if (jsBundle) addText(jsBundle.name, "JS bundle");
  if (fwNames.has("App")) addText(`${appDir}Frameworks/App.framework/App`, "Dart AOT strings");
  for (const e of zip.entries) {
    if (e.name.startsWith(appDir) && /^[^/]+\.lproj\/[^/]+\.strings$/.test(e.name.slice(appDir.length))) addText(e.name, "UI strings");
  }
  const signals = scanSignals(texts, linkedSdks, { searched, entitlements, binary: true });

  return {
    platform: "ios",
    inputKind: "ipa",
    framework,
    frameworkEvidence,
    signals,
    root: path,
    bundleId: typeof infoPlist.CFBundleIdentifier === "string" ? infoPlist.CFBundleIdentifier : undefined,
    version: typeof infoPlist.CFBundleShortVersionString === "string" ? infoPlist.CFBundleShortVersionString : undefined,
    notAudited,
    listing: [],
    ios: {
      infoPlist,
      infoPlistPath: infoEntry.name,
      privacyManifests,
      linkedSdks,
      entitlements,
      usesRequiredReasonApis,
      usesProtectedResources,
    },
  };
}

/** Entitlements are embedded as an XML plist inside the code signature. */
function extractEntitlements(bin: Buffer): Record<string, unknown> | undefined {
  let from = 0;
  while (true) {
    const start = bin.indexOf("<?xml", from, "latin1");
    if (start < 0) return undefined;
    const end = bin.indexOf("</plist>", start, "latin1");
    if (end < 0) return undefined;
    const chunk = bin.subarray(start, end + 8);
    if (chunk.length < 64 * 1024 && /application-identifier|com\.apple\.developer|aps-environment/.test(chunk.toString("latin1"))) {
      return parsePlist(Buffer.from(chunk));
    }
    from = end + 8;
  }
}
