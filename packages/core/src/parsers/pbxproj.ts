import { basename } from "node:path";
import { readText, walk } from "../util/fs.js";

export type BuildConfig = {
  name: string; // Debug / Release
  settings: Record<string, string>;
  baseConfigFile?: string; // xcconfig basename from baseConfigurationReference
};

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
    const baseConfigFile = header.match(/baseConfigurationReference = \w+ \/\* (.+?) \*\//)?.[1];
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

/** Read KEY = value pairs from every .xcconfig under dir, keyed by file basename. */
export function readXcconfigs(dir: string): Map<string, Record<string, string>> {
  const out = new Map<string, Record<string, string>>();
  for (const f of walk(dir, { exts: [".xcconfig", ".xcconfig.template"] })) {
    const vars: Record<string, string> = {};
    for (const line of (readText(f) ?? "").split("\n")) {
      const l = line.replace(/\/\/.*$/, "").trim();
      const m = l.match(/^([A-Za-z0-9_]+)(?:\[[^\]]*\])?\s*=\s*(.*)$/);
      if (m) vars[m[1]!] = m[2]!.trim();
    }
    out.set(basename(f), vars);
  }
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
    const base = release.match(/baseConfigurationReference = \w+ \/\* (.+?) \*\//)?.[1];
    return { settings: settingsOf(release), base };
  };
  const projectBody = [...objs.values()].find((b) => /\bisa = PBXProject;/.test(b));
  const project = configsOf(projectBody?.match(/buildConfigurationList = ([0-9A-Fa-f]{24})/)?.[1]);
  const xc = (file?: string) => (file ? xcconfigs.get(file) ?? xcconfigs.get(file + ".template") : undefined);
  const out: PbxTarget[] = [];
  for (const [id, body] of objs) {
    if (!/\bisa = PBXNativeTarget;/.test(body)) continue;
    const cfg = configsOf(body.match(/buildConfigurationList = ([0-9A-Fa-f]{24})/)?.[1]);
    const settings: Record<string, string> = { ...(project?.settings ?? {}), ...(xc(project?.base) ?? {}), ...(xc(cfg?.base) ?? {}), ...(cfg?.settings ?? {}) };
    const resolve = (value: string | undefined): string | undefined => {
      if (value === undefined) return undefined;
      let v = value;
      for (let pass = 0; pass < 5 && /\$[({]/.test(v); pass++) {
        v = v.replace(/\$[({]([A-Za-z0-9_]+)(?::[^)}]*)?[)}]/g, (whole, key: string) => (key === "inherited" ? "" : key === "TARGET_NAME" || key === "PRODUCT_NAME" && !settings.PRODUCT_NAME ? field(body, "name") ?? whole : settings[key] ?? whole));
      }
      return v.trim();
    };
    out.push({ id, name: field(body, "name") ?? id, productType: field(body, "productType") ?? "", settings, resolve });
  }
  return out;
}
