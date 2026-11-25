import { join } from "node:path";
import type { AppSignals, CodeUsage, DetectedSdk, Evidence, Framework, Signal } from "../types.js";
import { exists, isCommentLine, lineOf, readText, rel, VENDOR_DIRS, walk } from "../util/fs.js";
import {
  ACCOUNT_CREATION,
  ACCOUNT_DELETION,
  AI_CONSENT,
  AI_ENDPOINTS,
  AI_REPORTING,
  PRIVACY_LOGIN,
  PRIVACY_LOGIN_DEPS,
  PRIVACY_LINK,
  PURCHASES,
  PURCHASE_DEPS,
  RESTORE,
  RESTORE_DEPS,
  SIGN_IN,
  SUBSCRIPTION,
  UGC,
  UGC_BLOCK,
  UGC_DEPS,
  UGC_REPORT,
  BACKGROUND_MODES,
  THIRD_PARTY_LOGIN,
  THIRD_PARTY_LOGIN_DEPS,
  type SignalPattern,
} from "../knowledge/app-signals.js";
import { findSecrets } from "../knowledge/secrets.js";
import { SDK_SIGNATURES } from "../sdk-signatures.js";

/** One searchable piece of text: a source file (with line numbers) or text pulled out of a binary. */
export type TextSource = { file: string; text: string; lines: boolean; code: boolean };

const LANG_BY_EXT: [string, string][] = [
  [".swift", "Swift"], [".m", "Objective-C"], [".mm", "Objective-C"],
  [".kt", "Kotlin"], [".java", "Java"], [".dart", "Dart"],
  [".tsx", "TypeScript"], [".ts", "TypeScript"], [".jsx", "JavaScript"], [".js", "JavaScript"], [".mjs", "JavaScript"],
];
const STRING_EXTS = [".strings", ".xcstrings", ".storyboard", ".xib", ".arb"];
const JS_EXTS = [".js", ".jsx", ".ts", ".tsx", ".mjs"];
/** Folders in a React Native / Expo repo that are not the app's JS. */
const JS_SKIP = new Set([...VENDOR_DIRS, "ios", "android", "web-build", "coverage", "__tests__", "__mocks__", "e2e", "scripts", "server", "backend", "functions", "supabase", "docs", ".storybook", "storybook"]);

/** Android source sets that never ship: src/test, src/androidTest… */
export const TEST_SRC = /\/src\/(?:test|androidTest|testFixtures|sharedTest)\w*\//;

export type CodeSet = { files: string[]; searched: string[] };

/**
 * The app's own code and UI strings, in the places its framework keeps them:
 * Swift/Obj-C under the iOS folder, Kotlin/Java under the Android module, Dart under lib/
 * for Flutter, and JS/TS outside node_modules/ios/android for React Native and Expo.
 */
export function collectAppCode(root: string, framework: Framework, native: { iosDir?: string; androidSrcDirs?: string[] }): CodeSet {
  const files = new Set<string>();
  if (native.iosDir) {
    for (const f of walk(native.iosDir, { exts: [".swift", ".m", ".mm"] })) files.add(f);
    // String catalogs grow past the 2 MB source limit in apps with many languages.
    for (const f of walk(native.iosDir, { exts: STRING_EXTS, maxSize: 16 * 1024 * 1024 })) files.add(f);
  }
  for (const d of native.androidSrcDirs ?? []) {
    for (const f of walk(d, { exts: [".kt", ".java"] })) if (!TEST_SRC.test(f)) files.add(f);
    for (const f of walk(d, { exts: [".xml"] })) if (/\/res\/values[^/]*\/strings\.xml$/.test(f)) files.add(f);
  }
  if (framework === "flutter") {
    const lib = join(root, "lib");
    if (exists(lib)) for (const f of walk(lib, { exts: [".dart", ".arb"] })) files.add(f);
    for (const f of walk(root, { exts: [".arb"], maxFiles: 500 })) if (!f.includes("/ios/") && !f.includes("/android/")) files.add(f);
  }
  if (framework === "react-native" || framework === "expo") {
    for (const f of walk(root, { exts: [...JS_EXTS, ".json"], skipDirs: JS_SKIP, maxFiles: 20_000 })) {
      if (f.endsWith(".json")) {
        if (/\/(locales?|i18n|translations|lang)\//.test(f)) files.add(f);
      } else if (!/\.(test|spec|stories|d)\.[jt]sx?$/.test(f) && !/(babel|metro|jest|eslint|prettier|tailwind|webpack|app)\.config\.[jt]s$/.test(f)) {
        files.add(f);
      }
    }
  }
  const list = [...files].sort();
  const searched = new Set<string>();
  for (const f of list) {
    const lang = LANG_BY_EXT.find(([e]) => f.endsWith(e))?.[1];
    if (lang) searched.add(lang);
    else searched.add("UI strings");
  }
  return { files: list, searched: [...searched] };
}

export function readSources(root: string, files: string[]): TextSource[] {
  const out: TextSource[] = [];
  for (const f of files) {
    const text = readText(f);
    // A localized string's developer comment isn't shown to anyone: blank it, keeping positions.
    const shown = text && /\.(?:swift|mm?)$/.test(f) ? text.replace(/\bcomment:\s*"(?:[^"\\\n]|\\.)*"/g, (c) => " ".repeat(c.length)) : text;
    if (shown) out.push({ file: rel(root, f), text: shown, lines: true, code: LANG_BY_EXT.some(([e]) => f.endsWith(e)) });
  }
  return out;
}

/** All dependency names of a Flutter (pubspec.lock / pubspec.yaml) or JS (package.json) project, known or not. */
export function crossPlatformDeps(root: string, projectDir: string): DetectedSdk[] {
  const out: DetectedSdk[] = [];
  const pkgPath = join(projectDir, "package.json");
  const pkgText = readText(pkgPath);
  if (pkgText) {
    try {
      const pkg = JSON.parse(pkgText) as { dependencies?: Record<string, string> };
      for (const [name, version] of Object.entries(pkg.dependencies ?? {})) {
        out.push({ id: name, name, via: "npm", version, evidence: { file: rel(root, pkgPath), line: lineOf(pkgText, pkgText.indexOf(`"${name}"`)), detail: `${name}@${version}` }, filesAvailable: false });
      }
    } catch {
      /* ignore malformed package.json */
    }
  }
  const lockPath = join(projectDir, "pubspec.lock");
  const lock = readText(lockPath);
  if (lock) {
    for (const m of lock.matchAll(/^ {2}([a-z0-9_]+):\n((?: {4}.*\n)+)/gm)) {
      if (/dependency: "?transitive"?/.test(m[2]!)) continue;
      const version = m[2]!.match(/version: "([^"]+)"/)?.[1];
      out.push({ id: m[1]!, name: m[1]!, via: "pub", version, evidence: { file: rel(root, lockPath), line: lineOf(lock, m.index!), detail: `${m[1]}${version ? ` (${version})` : ""}` }, filesAvailable: false });
    }
  } else {
    const specPath = join(projectDir, "pubspec.yaml");
    const spec = readText(specPath);
    const deps = spec?.match(/^dependencies:\n((?:[ \t]+.*\n?|\n)+)/m)?.[1] ?? "";
    for (const m of deps.matchAll(/^ {2}([a-z0-9_]+):/gm)) {
      if (m[1] === "flutter") continue;
      out.push({ id: m[1]!, name: m[1]!, via: "pub", evidence: { file: rel(root, specPath), detail: m[1]! }, filesAvailable: false });
    }
  }
  return out;
}

/** Scan text for pattern groups; Dart/JS plugin calls become CodeUsage with origin "plugin". */
export function scanPatterns(sources: TextSource[], groups: { key: string; patterns: RegExp[] }[], origin: CodeUsage["origin"], maxPerKey = 3): CodeUsage[] {
  const out: CodeUsage[] = [];
  const counts = new Map<string, number>();
  for (const src of sources) {
    for (const g of groups) {
      if ((counts.get(g.key) ?? 0) >= maxPerKey) continue;
      const hit = firstMatch(src, g.patterns);
      if (!hit) continue;
      out.push({ key: g.key, symbol: hit.detail ?? "", origin, evidence: hit });
      counts.set(g.key, (counts.get(g.key) ?? 0) + 1);
    }
  }
  return out;
}

function firstMatch(src: TextSource, patterns: RegExp[]): Evidence | undefined {
  for (const re of patterns) {
    const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
    let m: RegExpExecArray | null;
    let guard = 0;
    while ((m = g.exec(src.text)) && guard++ < 50) {
      if (src.code && src.lines && isCommentLine(src.text, m.index)) continue;
      const detail = m[0].replace(/\s+/g, " ").trim().slice(0, 80);
      return src.lines ? { file: src.file, line: lineOf(src.text, m.index), detail } : { file: src.file, detail };
    }
  }
  return undefined;
}

const sigById = new Map(SDK_SIGNATURES.map((s) => [s.id, s]));

/**
 * Behaviour signals for the account, login and AI rules. `sources` is app code / UI strings
 * (or text pulled out of a binary), `deps` the detected dependencies.
 */
export function scanSignals(sources: TextSource[], deps: DetectedSdk[], opts: { searched: string[]; entitlements?: Record<string, unknown>; binary?: boolean }): AppSignals {
  const via: Signal["via"] = opts.binary ? "binary" : "code";
  const find = (patterns: SignalPattern[], max = 3): Signal[] => {
    const out: Signal[] = [];
    for (const p of patterns) {
      let n = 0;
      for (const src of sources) {
        if (n >= max) break;
        const e = firstMatch(src, [p.re]);
        if (e) {
          out.push({ id: p.id, name: p.name, evidence: e, via });
          n++;
        }
      }
    }
    return out;
  };

  const thirdPartyLogin = find(THIRD_PARTY_LOGIN, 2);
  const privacyLogin = find(PRIVACY_LOGIN, 2);
  const aiProviders = find(AI_ENDPOINTS, 2);
  for (const d of deps) {
    const login = THIRD_PARTY_LOGIN_DEPS.find((l) => l.deps.test(d.name));
    if (login) thirdPartyLogin.push({ id: login.id, name: login.name, evidence: d.evidence, via: "dependency" });
    if (PRIVACY_LOGIN_DEPS.test(d.name)) privacyLogin.push({ id: "siwa", name: "Sign in with Apple", evidence: d.evidence, via: "dependency" });
    const sig = sigById.get(d.id);
    if (sig?.category === "ai") aiProviders.push({ id: sig.id, name: sig.name, evidence: d.evidence, via: "dependency" });
  }
  if (opts.entitlements?.["com.apple.developer.applesignin"]) {
    privacyLogin.push({ id: "siwa", name: "Sign in with Apple", evidence: { detail: "com.apple.developer.applesignin entitlement" }, via: "config" });
  }

  const purchases = find(PURCHASES, 2);
  const restorePurchases = find(RESTORE, 2);
  const ugc = find(UGC, 2);
  for (const d of deps) {
    if (PURCHASE_DEPS.test(d.name)) purchases.push({ id: "iap-dep", name: d.name, evidence: d.evidence, via: "dependency" });
    if (RESTORE_DEPS.test(d.name)) restorePurchases.push({ id: "paywall-dep", name: `${d.name} (paywall with a restore button)`, evidence: d.evidence, via: "dependency" });
    if (UGC_DEPS.test(d.name)) ugc.push({ id: "chat-dep", name: `${d.name} (chat between users)`, evidence: d.evidence, via: "dependency" });
  }

  return {
    secrets: findSecrets(sources, !!opts.binary),
    signIn: find(SIGN_IN, 2),
    purchases,
    subscriptions: find(SUBSCRIPTION, 2),
    restorePurchases,
    ugc,
    ugcReport: find(UGC_REPORT, 2),
    ugcBlock: find(UGC_BLOCK, 2),
    privacyLink: find(PRIVACY_LINK, 1),
    backgroundUses: find(Object.entries(BACKGROUND_MODES).map(([id, m]) => ({ id, name: m.label, re: m.code })), 1),
    codeScanned: sources.length > 0,
    searched: opts.searched,
    accountCreation: find(ACCOUNT_CREATION, 2),
    accountDeletion: find(ACCOUNT_DELETION, 2),
    thirdPartyLogin,
    privacyLogin,
    aiProviders,
    aiConsent: find(AI_CONSENT, 2),
    aiReporting: find(AI_REPORTING, 2),
  };
}

/** Pull printable ASCII runs out of a binary (like `strings`), joined by newlines. */
export function printableStrings(buf: Buffer, minLen = 6, maxOut = 24 * 1024 * 1024): string {
  const parts: string[] = [];
  let start = -1;
  let total = 0;
  for (let i = 0; i <= buf.length; i++) {
    const c = i < buf.length ? buf[i]! : 0;
    const printable = c >= 0x20 && c < 0x7f;
    if (printable) {
      if (start < 0) start = i;
    } else if (start >= 0) {
      if (i - start >= minLen) {
        parts.push(buf.toString("latin1", start, i));
        total += i - start + 1;
        if (total > maxOut) break;
      }
      start = -1;
    }
  }
  return parts.join("\n");
}
