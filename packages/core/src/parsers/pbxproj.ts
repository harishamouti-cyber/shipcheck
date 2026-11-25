import { basename, dirname, join } from "node:path";
import { readText, walk } from "../util/fs.js";

export type BuildConfig = {
  name: string; // Debug / Release
  settings: Record<string, string>;
  baseConfigFile?: string; // xcconfig basename from baseConfigurationReference
};

/** The .xcconfig a build configuration is based on: classic file reference, or (Xcode 16) a path inside a synced folder. */
function baseConfigName(body: string): string | undefined {
  const rel = body.match(/baseConfigurationReferenceRelativePath = ("(?:[^"\\]|\\.)*"|[^;]+);/)?.[1];
  if (rel) return basename(rel.replace(/^"|"$/g, "").trim());
  const named = body.match(/baseConfigurationReference = \w+ \/\* (.+?) \*\//)?.[1];
  return named ? basename(named) : undefined;
}

/** Parse every XCBuildConfiguration block in a project.pbxproj (scalar settings only). */
export function parseBuildConfigs(pbx: string): BuildConfig[] {
  const out: BuildConfig[] = [];
  let from = 0;
  while (true) {
    const at = pbx.indexOf("isa = XCBuildConfiguration;", from);
    if (at < 0) break;
    const bsKey = pbx.indexOf("buildSettings = {", at);
    if (bsKey < 0) break;
    const header = pbx.slice(at, bsKey);
    const baseConfigFile = baseConfigName(header);
    // brace-match the buildSettings dictionary
    let depth = 0;
    let i = bsKey + "buildSettings = ".length;
    const start = i;
    for (; i < pbx.length; i++) {
      const ch = pbx[i];
      if (ch === "{") depth++;
      else if (ch === "}") {
        depth--;
        if (depth === 0) break;
      }
    }
    const body = pbx.slice(start + 1, i);
    const settings: Record<string, string> = {};
    const re = /^\s*"?([A-Za-z0-9_]+(?:\[[^\]]*\])?)"?\s*=\s*("(?:[^"\\]|\\.)*"|[^;(\n]+);/gm;
    let m: RegExpExecArray | null;
    while ((m = re.exec(body))) {
      let v = m[2]!.trim();
      if (v.startsWith('"')) v = v.slice(1, -1).replace(/\\"/g, '"').replace(/\\n/g, "\n");
      settings[m[1]!] = v;
    }
    const after = pbx.slice(i, i + 200);
    const name = after.match(/name = "?([^";]+)"?;/)?.[1] ?? "";
    out.push({ name, settings, baseConfigFile });
    from = i;
  }
  if (!out.length) {
    // Unusual/hand-written project file: treat every KEY = value; as one config.
    const settings: Record<string, string> = {};
    const re = /(?:^|[\s{;])([A-Z][A-Z0-9_]+)\s*=\s*("(?:[^"\\]|\\.)*"|[^;(\n{}]+);/gm;
    let m: RegExpExecArray | null;
    while ((m = re.exec(pbx))) {
      let v = m[2]!.trim();
      if (v.startsWith('"')) v = v.slice(1, -1);
      if (!(m[1]! in settings)) settings[m[1]!] = v;
    }
    out.push({ name: "", settings });
  }
  return out;
}

/** KEY = value pairs of one .xcconfig, following #include / #include? (relative to the including file). */
function readXcconfig(file: string, seen = new Set<string>()): Record<string, string> {
  if (seen.has(file)) return {};
  seen.add(file);
  const vars: Record<string, string> = {};
  for (const line of (readText(file) ?? "").split("\n")) {
    const inc = line.match(/^\s*#include\??\s+"([^"]+)"/);
    if (inc) {
      Object.assign(vars, readXcconfig(join(dirname(file), inc[1]!), seen));
      continue;
    }
    const l = line.replace(/(^|\s)\/\/.*$/, "").trim();
    const m = l.match(/^([A-Za-z0-9_]+)(\[[^\]]*\])?\s*=\s*(.*)$/);
    if (!m) continue;
    const key = m[1]! + (m[2] && /sdk=macosx/.test(m[2]) ? "[sdk=macosx*]" : "");
    if (m[2] && !key.includes("[")) continue; // conditional for another platform
    vars[key] = m[3]!.trim().replace(/;+$/, "").trim(); // Xcode tolerates a trailing semicolon
  }
  return vars;
}

/** Settings of every .xcconfig under dir (includes followed), keyed by file basename. */
export function readXcconfigs(dir: string): Map<string, Record<string, string>> {
  const out = new Map<string, Record<string, string>>();
  for (const f of walk(dir, { exts: [".xcconfig", ".xcconfig.template"] })) out.set(basename(f), readXcconfig(f));
  return out;
}

const NON_APP_BUNDLE = /(tests?|uitests|extension|widget|watch|intents|clip|notification|share|keyboard|action)(\b|$)/i;

export type ResolvedTarget = {
  settings: Record<string, string>;
  resolve: (value: string | undefined) => string | undefined;
};

/**
 * Pick the main app target's settings (Release preferred) and return a resolver for $(VAR) references,
 * using target settings, then its xcconfig (or a .template of it), then project-level defaults.
 */
export function mainTargetSettings(pbx: string, iosDir: string, infoPlistRel?: string): ResolvedTarget {
  const configs = parseBuildConfigs(pbx);
  const xcconfigs = readXcconfigs(iosDir);
  const isTarget = (c: BuildConfig) => !!c.settings.PRODUCT_BUNDLE_IDENTIFIER || !!c.settings.INFOPLIST_FILE || !!c.settings.PRODUCT_NAME;
  const projectLevel = configs.filter((c) => !isTarget(c));
  let candidates = infoPlistRel ? configs.filter((c) => c.settings.INFOPLIST_FILE?.replace(/^"|"$/g, "").replace(/^\$\(SRCROOT\)\//, "") === infoPlistRel) : [];
  if (!candidates.length) {
    candidates = configs.filter((c) => {
      const id = c.settings.PRODUCT_BUNDLE_IDENTIFIER;
      return id && !NON_APP_BUNDLE.test(id) && !/TEST_HOST|BUNDLE_LOADER/.test(Object.keys(c.settings).join(" "));
    });
    candidates.sort((a, b) => (a.settings.PRODUCT_BUNDLE_IDENTIFIER!.length - b.settings.PRODUCT_BUNDLE_IDENTIFIER!.length));
    const first = candidates[0]?.settings.PRODUCT_BUNDLE_IDENTIFIER;
    candidates = candidates.filter((c) => c.settings.PRODUCT_BUNDLE_IDENTIFIER === first);
  }
  const pick = (list: BuildConfig[]) => list.find((c) => /release/i.test(c.name)) ?? list[0];
  const target = pick(candidates);
  const project = pick(projectLevel);

  const xc = (file?: string) => (file ? xcconfigs.get(file) ?? xcconfigs.get(file + ".template") : undefined);
  const anyXcconfig = (key: string) => {
    for (const vars of xcconfigs.values()) if (vars[key] !== undefined) return vars[key];
    return undefined;
  };
  const settings: Record<string, string> = {
    ...(project?.settings ?? {}),
    ...(xc(project?.baseConfigFile) ?? {}),
    ...(xc(target?.baseConfigFile) ?? {}),
    ...(target?.settings ?? {}),
  };
  const lookup = (key: string): string | undefined => settings[key] ?? anyXcconfig(key);

  const resolve = (value: string | undefined): string | undefined => {
    if (value === undefined) return undefined;
    let v = value;
    for (let pass = 0; pass < 5 && /\$[({]/.test(v); pass++) {
      v = v.replace(/\$[({]([A-Za-z0-9_]+)(?::[^)}]*)?[)}]/g, (whole, key: string) => {
        if (key === "inherited") return "";
        const r = lookup(key);
        return r !== undefined ? r : whole;
      });
    }
    return v.trim();
  };
  return { settings, resolve };
}

// ---------------------------------------------------------------- targets

export type PbxTarget = { id: string; name: string; productType: string; settings: Record<string, string>; resolve: ResolvedTarget["resolve"] };

/** Every `ID /* comment *\/ = { … };` object in a project.pbxproj, by id. */
export function pbxObjects(pbx: string): Map<string, string> {
  const out = new Map<string, string>();
  const re = /^\s*([0-9A-Fa-f]{24})\s*(?:\/\*[^*]*\*\/\s*)?=\s*\{/gm;
  let m: RegExpExecArray | null;
  while ((m = re.exec(pbx))) {
    let depth = 0;
    let i = m.index + m[0].length - 1;
    const start = i;
    for (; i < pbx.length; i++) {
      const ch = pbx[i];
      if (ch === '"') {
        for (i++; i < pbx.length && pbx[i] !== '"'; i++) if (pbx[i] === "\\") i++;
      } else if (ch === "{") depth++;
      else if (ch === "}" && --depth === 0) break;
    }
    out.set(m[1]!, pbx.slice(start + 1, i));
    re.lastIndex = i;
  }
  return out;
}

function settingsOf(body: string): Record<string, string> {
  const bs = body.indexOf("buildSettings = {");
  if (bs < 0) return {};
  const settings: Record<string, string> = {};
  const re = /^\s*"?([A-Za-z0-9_]+(?:\[[^\]]*\])?)"?\s*=\s*("(?:[^"\\]|\\.)*"|[^;(\n]+);/gm;
  const sub = body.slice(bs + "buildSettings = {".length);
  let m: RegExpExecArray | null;
  while ((m = re.exec(sub))) {
    let v = m[2]!.trim();
    if (v.startsWith('"')) v = v.slice(1, -1).replace(/\\"/g, '"');
    settings[m[1]!] = v;
  }
  return settings;
}

/** Native targets with their Release (or first) build settings merged over project settings and xcconfigs. */
export function parseTargets(pbx: string, iosDir: string): PbxTarget[] {
  const objs = pbxObjects(pbx);
  const xcconfigs = readXcconfigs(iosDir);
  const field = (body: string, key: string) => body.match(new RegExp(`\\b${key} = ("(?:[^"\\\\]|\\\\.)*"|[^;]+);`))?.[1]?.replace(/^"|"$/g, "").trim();
  const configsOf = (listId: string | undefined) => {
    const list = listId ? objs.get(listId) : undefined;
    const ids = list?.match(/buildConfigurations = \(([^)]*)\)/)?.[1]?.match(/[0-9A-Fa-f]{24}/g) ?? [];
    const cfgs = ids.map((id) => objs.get(id) ?? "").filter(Boolean);
    const release = cfgs.find((c) => /\bname = "?Release"?;/.test(c)) ?? cfgs[0];
    if (!release) return undefined;
    const base = baseConfigName(release);
    return { settings: settingsOf(release), base };
  };
  const projectBody = [...objs.values()].find((b) => /\bisa = PBXProject;/.test(b));
  const project = configsOf(projectBody?.match(/buildConfigurationList = ([0-9A-Fa-f]{24})/)?.[1]);
  const xc = (file?: string) => (file ? xcconfigs.get(file) ?? xcconfigs.get(file + ".template") : undefined);
  const anyXcconfig = (key: string): string | undefined => {
    for (const vars of xcconfigs.values()) if (vars[key] !== undefined) return vars[key];
    return undefined;
  };
  const out: PbxTarget[] = [];
  for (const [id, body] of objs) {
    if (!/\bisa = PBXNativeTarget;/.test(body)) continue;
    const cfg = configsOf(body.match(/buildConfigurationList = ([0-9A-Fa-f]{24})/)?.[1]);
    const settings: Record<string, string> = { ...(project?.settings ?? {}), ...(xc(project?.base) ?? {}), ...(xc(cfg?.base) ?? {}), ...(cfg?.settings ?? {}) };
    const resolve = (value: string | undefined): string | undefined => {
      if (value === undefined) return undefined;
      let v = value;
      for (let pass = 0; pass < 5 && /\$[({]/.test(v); pass++) {
        v = v.replace(/\$[({]([A-Za-z0-9_]+)(?::[^)}]*)?[)}]/g, (whole, key: string) => (key === "inherited" ? "" : key === "TARGET_NAME" || key === "PRODUCT_NAME" && !settings.PRODUCT_NAME ? field(body, "name") ?? whole : settings[key] ?? anyXcconfig(key) ?? whole));
      }
      return v.trim();
    };
    out.push({ id, name: field(body, "name") ?? id, productType: field(body, "productType") ?? "", settings, resolve });
  }
  return out;
}

// ---------------------------------------------------------------- main app target and source membership

const APP_TYPE = "com.apple.product-type.application";
const TEST_TYPE = /bundle\.(?:unit-test|ui-testing)/;

/** True when the target builds for iOS (or iPadOS). Targets with no platform setting are iOS in old projects. */
export function buildsForIos(t: Pick<PbxTarget, "settings" | "resolve">): boolean {
  const sdk = t.resolve(t.settings.SDKROOT) ?? "";
  const supported = t.resolve(t.settings.SUPPORTED_PLATFORMS) ?? "";
  // SUPPORTED_PLATFORMS wins: a watch app can inherit SDKROOT = iphoneos.
  if (supported) return /\biphoneos\b/.test(supported);
  return !sdk || sdk === "iphoneos" || sdk === "auto";
}
export function buildsForMac(t: Pick<PbxTarget, "settings" | "resolve">): boolean {
  const sdk = t.resolve(t.settings.SDKROOT) ?? "";
  const supported = t.resolve(t.settings.SUPPORTED_PLATFORMS) ?? "";
  if (supported ? /\bmacosx\b/.test(supported) : sdk === "macosx") return true;
  return /^YES$/i.test(t.resolve(t.settings.SUPPORTS_MACCATALYST) ?? "") && buildsForIos(t);
}

/**
 * The app target a scan should read for a platform: an application product (never a test, extension or
 * watch app). With several (e.g. a direct-download and an App Store build of one Mac app) the name that
 * fits the distribution wins, then the shortest bundle id.
 */
export function mainAppTarget(pbx: string, dir: string, platform: "ios" | "macos", distribution?: "app-store" | "direct"): PbxTarget | undefined {
  const apps = parseTargets(pbx, dir).filter((t) => t.productType === APP_TYPE && (platform === "macos" ? buildsForMac(t) : buildsForIos(t)));
  const store = (t: PbxTarget) => /app.?store|\bmas\b/i.test(t.name);
  const id = (t: PbxTarget) => t.resolve(t.settings.PRODUCT_BUNDLE_IDENTIFIER) ?? "";
  return [...apps].sort((a, b) => {
    if (platform === "macos" && store(a) !== store(b)) return (store(a) === (distribution !== "direct") ? -1 : 1);
    const variant = (t: PbxTarget) => (/alpha|beta|staging|dev(?:elop\w*)?\b|debug|nightly|canary|internal|demo|sample|example|local|experimental/i.test(t.name) ? 1 : 0);
    return variant(a) - variant(b) || id(a).length - id(b).length || a.name.length - b.name.length;
  })[0];
}

/** Group and file paths (relative to the project folder), from the pbxproj group tree. */
function groupPaths(objs: Map<string, string>): Map<string, string> {
  const parent = new Map<string, string>();
  const ids = (body: string, field: string) => body.match(new RegExp(`\\b${field} = \\(([^)]*)\\)`))?.[1]?.match(/[0-9A-Fa-f]{24}/g) ?? [];
  for (const [id, b] of objs) if (/isa = PBX(?:Group|VariantGroup);/.test(b)) for (const c of ids(b, "children")) parent.set(c, id);
  const pathOf = (id: string): string => {
    const b = objs.get(id) ?? "";
    const own = b.match(/\bpath = ("(?:[^"\\]|\\.)*"|[^;]+);/)?.[1]?.replace(/^"|"$/g, "") ?? "";
    const tree = b.match(/sourceTree = ("[^"]*"|\w+);/)?.[1]?.replace(/"/g, "");
    const up = parent.get(id);
    const base = tree === "SOURCE_ROOT" || !up ? "" : pathOf(up);
    return [base, own].filter(Boolean).join("/");
  };
  const out = new Map<string, string>();
  for (const id of objs.keys()) out.set(id, pathOf(id));
  return out;
}

/**
 * Which source files belong only to other products: test bundles, and apps/extensions for another
 * platform. Files the project doesn't assign (Swift packages, shared folders) always stay in.
 */
export function outOfScope(pbx: string, dir: string, platform: "ios" | "macos"): (relPath: string) => boolean {
  const objs = pbxObjects(pbx);
  const paths = groupPaths(objs);
  const keepFiles = new Set<string>(), dropFiles = new Set<string>(), keepDirs: string[] = [], dropDirs: string[] = [];
  for (const t of parseTargets(pbx, dir)) {
    const body = objs.get(t.id) ?? "";
    const inScope = !TEST_TYPE.test(t.productType) && (platform === "macos" ? buildsForMac(t) : buildsForIos(t));
    const groups = body.match(/fileSystemSynchronizedGroups = \(([^)]*)\)/)?.[1]?.match(/[0-9A-Fa-f]{24}/g) ?? [];
    for (const g of groups) (inScope ? keepDirs : dropDirs).push(`${paths.get(g) ?? ""}/`);
    const phases = body.match(/buildPhases = \(([^)]*)\)/)?.[1]?.match(/[0-9A-Fa-f]{24}/g) ?? [];
    for (const ph of phases) {
      const pb = objs.get(ph) ?? "";
      if (!/isa = PBXSourcesBuildPhase;/.test(pb)) continue;
      for (const bf of pb.match(/files = \(([^)]*)\)/)?.[1]?.match(/[0-9A-Fa-f]{24}/g) ?? []) {
        const ref = (objs.get(bf) ?? "").match(/fileRef = ([0-9A-Fa-f]{24})/)?.[1];
        const p = ref ? paths.get(ref) : undefined;
        if (p) (inScope ? keepFiles : dropFiles).add(p);
      }
    }
  }
  const under = (p: string, dirs: string[]) => dirs.some((d) => d.length > 1 && p.startsWith(d));
  return (p) => !keepFiles.has(p) && !under(p, keepDirs) && (dropFiles.has(p) || under(p, dropDirs));
}
