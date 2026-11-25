import { XMLParser } from "fast-xml-parser";
import type { AndroidManifestFacts } from "../types.js";
import type { XmlNode } from "../util/axml.js";

/** Bit flags for android:foregroundServiceType as compiled into binary manifests. */
export const FGS_TYPE_FLAGS: Record<string, number> = {
  dataSync: 0x1,
  mediaPlayback: 0x2,
  phoneCall: 0x4,
  location: 0x8,
  connectedDevice: 0x10,
  mediaProjection: 0x20,
  camera: 0x40,
  microphone: 0x80,
  health: 0x100,
  remoteMessaging: 0x200,
  systemExempted: 0x400,
  shortService: 0x800,
  fileManagement: 0x1000,
  mediaProcessing: 0x2000,
  specialUse: 0x40000000,
};

export function decodeFgsTypes(v: string | number | boolean | undefined): string[] | undefined {
  if (v === undefined || v === false) return undefined;
  if (typeof v === "number") {
    if (v === 0) return [];
    return Object.entries(FGS_TYPE_FLAGS).filter(([, f]) => (v & f) === f).map(([n]) => n);
  }
  return String(v).split("|").map((s) => s.trim()).filter(Boolean);
}

/** Convert an element tree (from AXML or source XML) into manifest facts. */
export function manifestFromTree(root: XmlNode): AndroidManifestFacts {
  const manifest = root.tag === "manifest" ? root : root.children.find((c) => c.tag === "manifest");
  const facts: AndroidManifestFacts = { permissions: [], features: [], services: [], metaData: {}, launcherCategories: [] };
  if (!manifest) return facts;
  const a = (n: XmlNode, k: string) => n.attrs[k] ?? n.attrs[`android:${k}`];
  facts.packageName = str(manifest.attrs.package);
  facts.versionName = str(a(manifest, "versionName"));

  const visit = (n: XmlNode, inApp: boolean) => {
    if (/^(?:activity|activity-alias|service|receiver)$/.test(n.tag) && inApp && n.attrs["tools:node"] !== "remove") {
      const name = str(a(n, "name")) ?? n.tag;
      if (a(n, "exported") === undefined && n.children.some((c) => c.tag === "intent-filter")) (facts.missingExported ??= []).push(name);
      const bound = str(a(n, "permission"));
      if (n.tag === "service" && bound && /\.BIND_(?:ACCESSIBILITY|VPN)_SERVICE$/.test(bound)) (facts.boundServices ??= []).push({ name, permission: bound });
    }
    switch (n.tag) {
      case "application": {
        const d = a(n, "debuggable");
        if (d === true || d === "true") facts.debuggable = true;
        break;
      }
      case "uses-sdk": {
        facts.usesSdk = { minSdk: num(a(n, "minSdkVersion")), targetSdk: num(a(n, "targetSdkVersion")) };
        break;
      }
      case "uses-permission":
      case "uses-permission-sdk-23": {
        const name = str(a(n, "name"));
        if (name && !facts.permissions.includes(name)) facts.permissions.push(name);
        break;
      }
      case "uses-feature": {
        const name = str(a(n, "name"));
        const req = a(n, "required");
        if (name) facts.features.push({ name, required: !(req === false || req === "false") });
        break;
      }
      case "service": {
        const name = str(a(n, "name")) ?? "";
        const raw = a(n, "foregroundServiceType");
        facts.services.push({ name, foregroundServiceTypes: decodeFgsTypes(raw as any), rawTypeMissing: raw === undefined });
        break;
      }
      case "meta-data": {
        const name = str(a(n, "name"));
        const value = a(n, "value");
        if (name && inApp && value !== undefined) facts.metaData[name] = String(value);
        break;
      }
      case "category": {
        const name = str(a(n, "name"));
        if (name && /LAUNCHER/.test(name)) facts.launcherCategories.push(name);
        break;
      }
    }
    for (const c of n.children) visit(c, inApp || n.tag === "application");
  };
  for (const c of manifest.children) visit(c, false);
  return facts;
}

/** Parse a source (text) AndroidManifest.xml into the same tree shape. */
export function parseManifestXml(text: string): XmlNode {
  const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "", preserveOrder: true, allowBooleanAttributes: true });
  const parsed = parser.parse(text) as any[];
  const convert = (obj: any): XmlNode | undefined => {
    const tag = Object.keys(obj).find((k) => k !== ":@");
    if (!tag || tag === "#text" || tag === "?xml" || tag === "#comment") return undefined;
    const attrs: Record<string, string> = {};
    for (const [k, v] of Object.entries(obj[":@"] ?? {})) attrs[k] = String(v);
    const children = (obj[tag] as any[]).map(convert).filter(Boolean) as XmlNode[];
    return { tag, attrs, children };
  };
  const children = parsed.map(convert).filter(Boolean) as XmlNode[];
  return { tag: "#document", attrs: {}, children };
}

export function formFactorOf(m: AndroidManifestFacts): "phone" | "wear" | "tv" | "auto" | "xr" {
  const has = (n: string) => m.features.some((f) => f.name === n && f.required);
  if (has("android.hardware.type.watch")) return "wear";
  if (has("android.hardware.type.automotive")) return "auto";
  if (has("android.software.leanback") || m.launcherCategories.includes("android.intent.category.LEANBACK_LAUNCHER") && !m.launcherCategories.includes("android.intent.category.LAUNCHER")) return "tv";
  if (m.features.some((f) => f.required && /^android\.software\.xr\./.test(f.name))) return "xr";
  return "phone";
}

/** Add line numbers for services and permissions found in a source manifest. */
export function locateManifestLines(facts: AndroidManifestFacts, text: string, file: string): void {
  const lineOfName = (name: string): number | undefined => {
    const idx = text.indexOf(`android:name="${name}"`);
    return idx < 0 ? undefined : text.slice(0, idx).split("\n").length;
  };
  facts.permissionEvidence ??= {};
  for (const p of facts.permissions) {
    if (facts.permissionEvidence[p]) continue;
    const line = lineOfName(p);
    if (line) facts.permissionEvidence[p] = { file, line, detail: p };
  }
  for (const s of facts.services) {
    if (s.manifestFile === file && s.line === undefined) s.line = lineOfName(s.name);
  }
}

function str(v: unknown): string | undefined {
  return v === undefined || v === null ? undefined : String(v);
}
function num(v: unknown): number | undefined {
  if (v === undefined) return undefined;
  const n = typeof v === "number" ? v : parseInt(String(v), 10);
  return Number.isFinite(n) ? n : undefined;
}
