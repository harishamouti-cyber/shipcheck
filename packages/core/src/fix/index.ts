import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join, posix } from "node:path";
import plist from "plist";
import type { AppFacts, ScanReport } from "../types.js";
import { REQUIRED_REASON_CATEGORIES } from "../knowledge/required-reason.js";
import { SDK_SIGNATURES } from "../sdk-signatures.js";
import { parsePlist } from "../util/plist.js";
import { readText } from "../util/fs.js";
import { pbxObjects } from "../parsers/pbxproj.js";

/**
 * `shipcheck fix`: mechanical fixes ShipCheck can make safely. Anything that is a statement to
 * Apple or Google (export compliance, purpose-string wording, data the app collects) is left to
 * the developer and listed with exact instructions instead.
 */
export type FixAction = {
  ruleId: string;
  /** Path relative to the scan root. */
  file: string;
  kind: "create" | "edit";
  summary: string;
  /** Things the developer should double-check. */
  notes: string[];
  content: string;
};
export type ManualStep = { ruleId: string; title: string; message: string; fix: string; where?: string };
export type FixPlan = { actions: FixAction[]; manual: ManualStep[] };

/** The reason most apps mean for each required-reason category. The developer is told to confirm it. */
const DEFAULT_REASON: Record<string, string> = {
  NSPrivacyAccessedAPICategoryFileTimestamp: "C617.1",
  NSPrivacyAccessedAPICategorySystemBootTime: "35F9.1",
  NSPrivacyAccessedAPICategoryDiskSpace: "E174.1",
  NSPrivacyAccessedAPICategoryActiveKeyboards: "54BD.1",
  NSPrivacyAccessedAPICategoryUserDefaults: "CA92.1",
};

const FIXED_BY_ACTIONS = new Set(["IOS-PRIV-001", "IOS-PRIV-002", "AND-FGS-001"]);

export function planFixes(facts: AppFacts, report: ScanReport): FixPlan {
  const actions: FixAction[] = [];
  const ids = new Set(report.findings.map((f) => f.ruleId));
  if (facts.inputKind === "xcode-project" && facts.platform === "ios" && (ids.has("IOS-PRIV-001") || ids.has("IOS-PRIV-002"))) {
    actions.push(...privacyManifestFix(facts));
  }
  if (facts.android?.hasSource && ids.has("AND-FGS-001")) {
    const a = foregroundServicePermissionFix(facts);
    if (a) actions.push(a);
  }
  const fixedRules = new Set(actions.map((a) => a.ruleId));
  // The privacy manifest action covers both the missing-manifest and the undeclared-category findings.
  if (fixedRules.has("IOS-PRIV-001") || fixedRules.has("IOS-PRIV-002")) fixedRules.add("IOS-PRIV-001").add("IOS-PRIV-002");
  const manual: ManualStep[] = [];
  const seen = new Set<string>();
  for (const f of report.findings) {
    // A rule is "fixed" only for the parts the actions cover; keep anything else (e.g. AND-FGS-001 missing types).
    if (FIXED_BY_ACTIONS.has(f.ruleId) && fixedRules.has(f.ruleId) && coveredBy(f.ruleId, f.message)) continue;
    const key = `${f.ruleId}:${f.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const e = f.evidence.find((x) => x.file);
    manual.push({ ruleId: f.ruleId, title: f.rule.title, message: f.message, fix: f.rule.fix, where: e?.file ? `${e.file}${e.line ? `:${e.line}` : ""}` : undefined });
  }
  return { actions, manual };
}

function coveredBy(ruleId: string, message: string): boolean {
  // Only the FOREGROUND_SERVICE(_TYPE) permission findings; missing types and runtime permissions stay manual.
  if (ruleId === "AND-FGS-001") return /doesn't request android\.permission\.FOREGROUND_SERVICE\.|is not declared\. startForeground\(\)/.test(message);
  return true;
}

/** Write the planned files. Paths are relative to `root`. */
export function applyFixes(root: string, actions: FixAction[]): string[] {
  const written: string[] = [];
  for (const a of actions) {
    const full = join(root, a.file);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, a.content);
    written.push(a.file);
  }
  return written;
}

// ---------------------------------------------------------------- privacy manifest

function privacyManifestFix(facts: AppFacts): FixAction[] {
  const ios = facts.ios!;
  const used = [...new Set(ios.usesRequiredReasonApis.filter((u) => u.origin !== "sdk").map((u) => u.key))];
  const existing = ios.privacyManifests.find((m) => m.owner === "app");
  const notes: string[] = [];
  let data: Record<string, unknown>;
  let file: string;
  if (existing) {
    file = existing.path;
    data = (parsePlist(Buffer.from(readText(join(facts.root, file)) ?? "")) ?? {}) as Record<string, unknown>;
  } else {
    const dir = ios.infoPlistPath ? posix.dirname(ios.infoPlistPath) : undefined;
    if (!dir) return [];
    file = dir === "." ? "PrivacyInfo.xcprivacy" : `${dir}/PrivacyInfo.xcprivacy`;
    const tracking = ios.linkedSdks.filter((s) => SDK_SIGNATURES.find((g) => g.id === s.id)?.tracking);
    data = { NSPrivacyCollectedDataTypes: [], NSPrivacyAccessedAPITypes: [] };
    if (tracking.length) notes.push(`NSPrivacyTracking wasn't set: the app links tracking SDKs (${tracking.map((t) => t.name).join(", ")}). Set it to true and list NSPrivacyTrackingDomains if you track users.`);
    else data = { NSPrivacyTracking: false, NSPrivacyTrackingDomains: [], ...data };
    notes.push("Add the data types your app collects to NSPrivacyCollectedDataTypes (Xcode's privacy report helps). ShipCheck can't decide that for you.");
  }
  const types = (Array.isArray(data.NSPrivacyAccessedAPITypes) ? data.NSPrivacyAccessedAPITypes : []) as { NSPrivacyAccessedAPIType?: string; NSPrivacyAccessedAPITypeReasons?: string[] }[];
  const declared = new Set(types.map((t) => t.NSPrivacyAccessedAPIType));
  const added: string[] = [];
  for (const key of used) {
    if (declared.has(key)) continue;
    const reason = DEFAULT_REASON[key];
    if (!reason) continue;
    types.push({ NSPrivacyAccessedAPIType: key, NSPrivacyAccessedAPITypeReasons: [reason] });
    const cat = REQUIRED_REASON_CATEGORIES.find((c) => c.key === key)!;
    added.push(key);
    const other = cat.reasons.filter((r) => r.code !== reason && !/SDKs only/.test(r.summary)).map((r) => `${r.code} (${r.summary})`);
    notes.push(`${cat.label}: declared reason ${reason} (${cat.reasons.find((r) => r.code === reason)?.summary}). If that's not how you use it, pick another: ${other.join("; ")}.`);
  }
  data.NSPrivacyAccessedAPITypes = types;
  if (existing && !added.length) return [];
  const actions: FixAction[] = [{
    ruleId: existing ? "IOS-PRIV-002" : "IOS-PRIV-001",
    file,
    kind: existing ? "edit" : "create",
    summary: existing
      ? `Declare ${added.length} required-reason API ${added.length === 1 ? "category" : "categories"} in ${basename(file)}`
      : `Create the app's privacy manifest${added.length ? ` declaring ${added.length} required-reason API ${added.length === 1 ? "category" : "categories"}` : ""}`,
    notes,
    content: plist.build(data as plist.PlistObject) + "\n",
  }];
  if (!existing) {
    const pbxAction = addToXcodeProject(facts, file);
    if (pbxAction === "synced") notes.push("Your project uses Xcode folder sync, so the file is part of the app target automatically.");
    else if (pbxAction) actions.push(pbxAction);
    else notes.push("Add PrivacyInfo.xcprivacy to your app target in Xcode (File > Add Files to…, tick the app target). ShipCheck couldn't safely edit this project file.");
  }
  return actions;
}

function newId(pbx: string, seed: number): string {
  for (let i = 0; ; i++) {
    const id = (0x5c00000000000000n + BigInt(seed * 1000 + i)).toString(16).toUpperCase().padStart(24, "A");
    if (!pbx.includes(id)) return id;
  }
}

/**
 * Add a resource file to the main app target of a classic (non-synchronized) project.pbxproj:
 * a PBXFileReference in the Info.plist's group, and a PBXBuildFile in the target's Resources phase.
 * Returns "synced" for folder-synchronized projects, or undefined when the structure isn't the usual one.
 */
export function addToXcodeProject(facts: AppFacts, fileRel: string): FixAction | "synced" | undefined {
  const pbx = facts.ios?.pbxprojText;
  if (!pbx) return undefined;
  if (pbx.includes("PBXFileSystemSynchronizedRootGroup")) return "synced";
  const objs = pbxObjects(pbx);
  const name = basename(fileRel);
  const plistName = facts.ios?.infoPlistPath ? basename(facts.ios.infoPlistPath) : "Info.plist";
  // The group that holds the app's Info.plist is where the new file goes.
  const plistRef = [...objs].find(([, b]) => /isa = PBXFileReference;/.test(b) && new RegExp(`path = "?(?:[^";]*/)?${plistName.replace(".", "\\.")}"?;`).test(b))?.[0];
  const group = plistRef ? [...objs].find(([, b]) => /isa = PBXGroup;/.test(b) && b.includes(plistRef))?.[0] : undefined;
  // Main app target: the application target whose name matches the Info.plist folder, else the first one.
  const apps = [...objs].filter(([, b]) => /isa = PBXNativeTarget;/.test(b) && /productType = "com\.apple\.product-type\.application";/.test(b));
  const folder = posix.basename(posix.dirname(fileRel));
  const target = apps.find(([, b]) => new RegExp(`\\bname = "?${folder}"?;`).test(b)) ?? apps[0];
  const phaseIds = target?.[1].match(/buildPhases = \(([^)]*)\)/)?.[1]?.match(/[0-9A-Fa-f]{24}/g) ?? [];
  const resources = phaseIds.find((id) => /isa = PBXResourcesBuildPhase;/.test(objs.get(id) ?? ""));
  if (!group || !resources) return undefined;
  const refId = newId(pbx, 1);
  const buildId = newId(pbx + refId, 2);
  let out = pbx;
  const insertAfter = (marker: string, text: string): boolean => {
    const i = out.indexOf(marker);
    if (i < 0) return false;
    const j = out.indexOf("\n", i) + 1;
    out = out.slice(0, j) + text + out.slice(j);
    return true;
  };
  const listAdd = (id: string, field: "children" | "files", entry: string): boolean => {
    const start = out.search(new RegExp(`\\b${id}\\b[^=]*= \\{`));
    if (start < 0) return false;
    const f = out.indexOf(`${field} = (`, start);
    if (f < 0) return false;
    const end = out.indexOf(");", f);
    const indent = out.slice(out.lastIndexOf("\n", end) + 1, end);
    out = out.slice(0, end) + `\t${entry},\n` + indent + out.slice(end);
    return true;
  };
  const ok =
    insertAfter("/* Begin PBXFileReference section */", `\t\t${refId} /* ${name} */ = {isa = PBXFileReference; lastKnownFileType = text.xml; path = ${name}; sourceTree = "<group>"; };\n`) &&
    insertAfter("/* Begin PBXBuildFile section */", `\t\t${buildId} /* ${name} in Resources */ = {isa = PBXBuildFile; fileRef = ${refId} /* ${name} */; };\n`) &&
    listAdd(group, "children", `${refId} /* ${name} */`) &&
    listAdd(resources, "files", `${buildId} /* ${name} in Resources */`);
  if (!ok) return undefined;
  const pbxPath = findPbxPath(facts);
  if (!pbxPath) return undefined;
  return { ruleId: "IOS-PRIV-001", file: pbxPath, kind: "edit", summary: `Add ${name} to the app target's resources`, notes: [], content: out };
}

function findPbxPath(facts: AppFacts): string | undefined {
  const plistDir = facts.ios?.infoPlistPath ? posix.dirname(facts.ios.infoPlistPath) : "";
  const base = plistDir.includes("/") ? posix.dirname(plistDir) : "";
  for (const candidate of [base, ""]) {
    const dir = join(facts.root, candidate);
    for (const n of safeList(dir)) if (n.endsWith(".xcodeproj") && n !== "Pods.xcodeproj") return posix.join(candidate, n, "project.pbxproj");
  }
  return undefined;
}

function safeList(d: string): string[] {
  try {
    return readdirSync(d);
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------- Android foreground service permissions

const FGS_PERMISSION: Record<string, string> = {
  camera: "CAMERA", connectedDevice: "CONNECTED_DEVICE", dataSync: "DATA_SYNC", health: "HEALTH", location: "LOCATION",
  mediaPlayback: "MEDIA_PLAYBACK", mediaProcessing: "MEDIA_PROCESSING", mediaProjection: "MEDIA_PROJECTION", microphone: "MICROPHONE",
  phoneCall: "PHONE_CALL", remoteMessaging: "REMOTE_MESSAGING", specialUse: "SPECIAL_USE", systemExempted: "SYSTEM_EXEMPTED", shortService: "",
};

function foregroundServicePermissionFix(facts: AppFacts): FixAction | undefined {
  const a = facts.android!;
  if (!a.manifestPath) return undefined;
  const text = readText(join(facts.root, a.manifestPath));
  if (!text) return undefined;
  const have = new Set(a.permissions);
  const need: string[] = [];
  const services = a.manifest.services.filter((s) => s.foregroundServiceTypes?.length && (!s.manifestFile || s.manifestFile === a.manifestPath));
  if (!services.length) return undefined;
  if (!have.has("android.permission.FOREGROUND_SERVICE")) need.push("android.permission.FOREGROUND_SERVICE");
  for (const s of services) {
    for (const t of s.foregroundServiceTypes ?? []) {
      const p = FGS_PERMISSION[t] ? `android.permission.FOREGROUND_SERVICE_${FGS_PERMISSION[t]}` : undefined;
      if (p && !have.has(p) && !need.includes(p)) need.push(p);
    }
  }
  if (!need.length) return undefined;
  const at = text.search(/^[ \t]*<application\b/m);
  if (at < 0) return undefined;
  const indent = text.slice(at).match(/^[ \t]*/)![0];
  const lines = need.map((p) => `${indent}<uses-permission android:name="${p}" />\n`).join("");
  return {
    ruleId: "AND-FGS-001",
    file: a.manifestPath,
    kind: "edit",
    summary: `Declare ${need.length} foreground service permission${need.length === 1 ? "" : "s"} in AndroidManifest.xml`,
    notes: ["Also fill in the foreground service declaration in Play Console > App content."],
    content: text.slice(0, at) + lines + text.slice(at),
  };
}
