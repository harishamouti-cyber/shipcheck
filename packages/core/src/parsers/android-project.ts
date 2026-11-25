import { readdirSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { AppFacts, DetectedSdk, Evidence, Framework, NativeLib } from "../types.js";
import { TEST_SRC } from "./app-code.js";
import { exists, lineOf, readText, rel, walk } from "../util/fs.js";
import { minLoadAlignment } from "../util/elf.js";
import { readFileSync } from "node:fs";
import { formFactorOf, locateManifestLines, manifestFromTree, parseManifestXml } from "./android-manifest.js";
import { findSignatureByGradle, findSignatureByNpm, findSignatureByPub } from "../sdk-signatures.js";
import { collectAppCode, crossPlatformDeps, readSources, scanSignals, type TextSource } from "./app-code.js";
import { ANDROID_PERMISSION_USE_BY_NAME, requestsByName } from "../knowledge/android-permissions.js";
import { frameworkEvidenceFor } from "./ios-project.js";

/** Parse an Android Gradle project (native, or the android/ folder of a Flutter / React Native app). */
export function parseAndroidProject(root: string, androidDir: string, framework: Framework, moduleDirArg?: string): AppFacts {
  const notAudited: string[] = [];
  const moduleDir = moduleDirArg ?? findAppModules(androidDir)[0];
  if (!moduleDir) throw new Error(`No Android application module (com.android.application) found in ${androidDir}`);

  const gradleFile = ["build.gradle.kts", "build.gradle"].map((f) => join(moduleDir, f)).find(exists)!;
  // Module build file plus scripts it pulls in with `apply from:` (shared config like common.gradle).
  const segments = withAppliedScripts(gradleFile, moduleDir);
  const gradle = segments.map((x) => x.text).join("\n");
  /** Map an index in the combined text back to its real file and line. */
  const where = (index: number | undefined): { file: string; line?: number } => {
    if (index === undefined) return { file: rel(root, gradleFile) };
    let seg = segments[0]!;
    for (const x of segments) if (x.offset <= index) seg = x;
    return { file: rel(root, seg.file), line: lineOf(seg.text, index - seg.offset) };
  };
  const catalog = readCatalog(androidDir);
  const props = readGradleProps(androidDir);
  const rootGradle = ["build.gradle.kts", "build.gradle"].map((f) => readText(join(androidDir, f))).find(Boolean) ?? "";

  // ---- manifest
  const manifestPath = join(moduleDir, "src", "main", "AndroidManifest.xml");
  const manifestText = readText(manifestPath);
  const manifest = manifestText
    ? manifestFromTree(parseManifestXml(manifestText))
    : { permissions: [], features: [], services: [], metaData: {}, launcherCategories: [] };
  if (!manifestText) notAudited.push("No src/main/AndroidManifest.xml found in the app module.");
  for (const s of manifest.services) s.manifestFile = rel(root, manifestPath);
  if (manifestText) locateManifestLines(manifest, manifestText, rel(root, manifestPath));

  // Local library modules (implementation project(":x")) get merged into the app at build time.
  const localModules = collectLocalModules(gradle, androidDir);
  const moduleSegments: Segment[] = [];
  for (const mod of localModules) {
    const libManifestPath = join(mod, "src", "main", "AndroidManifest.xml");
    const libText = readText(libManifestPath);
    if (libText) {
      const lib = manifestFromTree(parseManifestXml(libText));
      const libRel = rel(root, libManifestPath);
      for (const s of lib.services) s.manifestFile = libRel;
      locateManifestLines(lib, libText, libRel);
      manifest.permissionEvidence = { ...lib.permissionEvidence, ...manifest.permissionEvidence };
      for (const p of lib.permissions) if (!manifest.permissions.includes(p)) manifest.permissions.push(p);
      for (const s of lib.services) manifest.services.push(s);
      manifest.features.push(...lib.features);
      manifest.metaData = { ...lib.metaData, ...manifest.metaData };
    }
    const g = ["build.gradle.kts", "build.gradle"].map((f) => join(mod, f)).find(exists);
    if (g) moduleSegments.push({ file: g, text: readText(g) ?? "", offset: 0 });
  }
  notAudited.push(
    localModules.length
      ? `Merged manifests from ${localModules.length} local module(s); manifests from external SDKs are only visible in a built APK.`
      : "Manifests from external SDKs aren't merged in a source scan; scan the built APK for the full merged manifest.",
  );

  // ---- SDK levels
  const target = resolveSdkLevel(gradle, "targetSdk", catalog, props, rootGradle);
  const min = resolveSdkLevel(gradle, "minSdk", catalog, props, rootGradle);
  const convention = target.value === undefined && !target.raw ? conventionSdkLevel(androidDir, "targetSdk", catalog) : undefined;
  const flutterDefault = /^flutter\./.test(target.raw ?? "") ? flutterSdkLevel(androidDir, "targetSdk") : undefined;
  let targetSdk = target.value ?? convention?.value ?? flutterDefault ?? manifest.usesSdk?.targetSdk;
  let targetSdkSource: Evidence | undefined = convention ? { file: rel(root, convention.file), line: convention.line, detail: `targetSdk ${convention.value}` } : target.value || flutterDefault
    ? { ...where(target.index), detail: flutterDefault ? `${target.raw} (${flutterDefault} in the installed Flutter SDK)` : target.raw }
    : manifest.usesSdk?.targetSdk
      ? { file: rel(root, manifestPath), detail: "uses-sdk targetSdkVersion" }
      : undefined;
  if (targetSdk === undefined) {
    notAudited.push(
      target.raw
        ? `targetSdk is set indirectly (${target.raw}) and could not be resolved. Scan the built APK to check it.`
        : "targetSdk could not be found in the app module build file.",
    );
  }

  // ---- dependencies
  type LocatedDep = Dep & { evidenceAt: { file: string; line?: number } };
  const deps: LocatedDep[] = gradleDependencies(gradle, catalog).map((d) => ({ ...d, evidenceAt: where(d.index) }));
  for (const seg of moduleSegments) {
    for (const d of gradleDependencies(seg.text, catalog)) {
      if (!deps.some((x) => x.coord === d.coord)) deps.push({ ...d, evidenceAt: { file: rel(root, seg.file), line: d.line } });
    }
  }
  const linkedSdks: DetectedSdk[] = deps.map((d) => ({
    id: findSignatureByGradle(d.coord)?.id ?? d.coord,
    name: d.coord,
    via: "gradle" as const,
    version: d.version,
    evidence: { ...d.evidenceAt, detail: `${d.coord}${d.version ? ":" + d.version : ""}` },
    filesAvailable: false,
  }));
  linkedSdks.push(...crossPlatformSdks(root, root));

  const billing = deps.find((d) => d.coord === "com.android.billingclient:billing" || d.coord === "com.android.billingclient:billing-ktx");

  // ---- sources
  const sources = [moduleDir, ...localModules].flatMap((m) => walk(join(m, "src"), { exts: [".kt", ".java"] })).filter((f) => !TEST_SRC.test(f));
  const startForegroundClasses: string[] = [];
  for (const f of sources) {
    const t = readText(f);
    if (t && /\bstartForeground\s*\(/.test(t)) startForegroundClasses.push(basename(f).replace(/\.(kt|java)$/, ""));
  }

  // ---- app code in the framework's language (Kotlin/Java, plus Dart or JS/TS for Flutter / React Native)
  const code = collectAppCode(root, framework, { androidSrcDirs: [moduleDir, ...localModules].map((m) => join(m, "src")) });
  const texts = readSources(root, code.files);
  const crossDeps = framework === "native" ? [] : crossPlatformDeps(root, root);
  const allDeps = [...linkedSdks, ...crossDeps.filter((d) => !linkedSdks.some((l) => l.name === d.name))];
  const signals = scanSignals(texts, allDeps, { searched: code.searched });
  const permissionUsage = texts.length ? findPermissionUsage(manifest.permissions, texts, allDeps) : undefined;

  // ---- native libs in jniLibs
  const nativeLibs: NativeLib[] = [];
  const jni = join(moduleDir, "src", "main", "jniLibs");
  for (const so of exists(jni) ? walk(jni, { exts: [".so"], maxSize: 512 * 1024 * 1024 }) : []) {
    const abi = basename(dirname(so));
    let minAlign: number | undefined;
    try {
      minAlign = minLoadAlignment(readFileSync(so));
    } catch {
      /* unreadable */
    }
    nativeLibs.push({ path: rel(root, so), abi, minLoadAlign: minAlign });
  }

  return {
    platform: "android",
    inputKind: "android-project",
    framework,
    frameworkEvidence: frameworkEvidenceFor(root, framework),
    signals,
    root,
    module: rel(root, moduleDir) || undefined,
    bundleId: resolveApplicationId(gradle) ?? gradle.match(/\bnamespace\s*=?\s*["']([^"']+)["']/)?.[1] ?? manifest.packageName,
    version: (gradle.match(/versionName\s*=?\s*["']([^"']+)["']/) ?? [])[1] ?? manifest.versionName,
    notAudited,
    listing: [],
    android: {
      manifest,
      manifestPath: manifestText ? rel(root, manifestPath) : undefined,
      targetSdk,
      targetSdkSource,
      targetSdkFromFlutter: targetSdk === undefined && /^flutter\./.test(target.raw ?? "") ? true : undefined,
      minSdk: min.value ?? manifest.usesSdk?.minSdk,
      formFactor: formFactorOf(manifest),
      permissions: manifest.permissions,
      linkedSdks,
      allDependencies: allDeps.map((d) => d.name),
      permissionUsage,
      playBillingVersion: billing?.version,
      playBillingEvidence: billing ? { ...billing.evidenceAt, detail: `${billing.coord}:${billing.version ?? "?"}` } : undefined,
      nativeLibs,
      startForegroundClasses,
      hasSource: sources.length > 0,
    },
  };
}

const APP_PLUGIN = /(com\.android\.application|plugins\.android\.application|android\.application)/;

/** True when a Gradle file applies the Android application plugin (ignoring `apply false` declarations). */
const BUILD_LOGIC = /^(?:buildSrc|build-?(?:logic|plugins?|conventions?|tools?)|gradle-?plugins?|convention(?:-plugins?)?|plugins?)$/i;

export function isAppModule(dir: string): boolean {
  if (BUILD_LOGIC.test(basename(dir))) return false; // defines plugins, isn't an app
  for (const f of ["build.gradle.kts", "build.gradle"]) {
    const t = readText(join(dir, f));
    if (!t) continue;
    for (const line of t.split("\n")) {
      if (APP_PLUGIN.test(line) && !/apply\s*\(?\s*false/.test(line) && !/^\s*\/\//.test(line)) return true;
    }
    // A convention plugin can apply com.android.application; only an app has an applicationId.
    if (/^\s*applicationId\s*(?:=|\(|\s)\s*["']/m.test(t) && /\bandroid\s*\{|\bandroidComponents\b/.test(t)) return true;
  }
  return false;
}

/** All application modules, `app` first. Uses settings.gradle includes, then direct subfolders. */
export function findAppModules(androidDir: string): string[] {
  if (isAppModule(androidDir)) return [androidDir];
  const dirs = new Set<string>();
  const settings = ["settings.gradle.kts", "settings.gradle"].map((f) => readText(join(androidDir, f))).find(Boolean) ?? "";
  for (const m of settings.matchAll(/["']:([\w\-:.]+)["']/g)) dirs.add(join(androidDir, ...m[1]!.split(":")));
  for (const name of safeList(androidDir)) {
    if (!name.startsWith(".") && name !== "build" && name !== "gradle") dirs.add(join(androidDir, name));
  }
  let apps = [...dirs].filter((d) => isDir(d) && isAppModule(d));
  // Sample and test apps beside the real one aren't what ships.
  const real = apps.filter((d) => !/(?:^|[/_-])(?:demos?|samples?|examples?|playground|catalog|benchmarks?|\w*tests?)(?=$|[/_-])/i.test(rel(androidDir, d)));
  if (real.length) apps = real;
  apps.sort((a, b) => (basename(a) === "app" ? -1 : basename(b) === "app" ? 1 : a.localeCompare(b)));
  return apps;
}

/** @deprecated use findAppModules */
export function findAppModule(androidDir: string): string | undefined {
  return findAppModules(androidDir)[0];
}

type Segment = { file: string; text: string; offset: number };

/** Local Gradle modules referenced with project(":a:b"), followed transitively. */
function collectLocalModules(appGradle: string, androidDir: string): string[] {
  const found = new Set<string>();
  const queue = [appGradle];
  while (queue.length && found.size < 300) {
    const text = queue.shift()!;
    for (const m of text.matchAll(/project\s*\(\s*(?:path\s*[:=]\s*)?["']:([\w\-:.]+)["']\s*\)/g)) {
      const dir = join(androidDir, ...m[1]!.split(":"));
      if (found.has(dir) || !isDir(dir)) continue;
      found.add(dir);
      const g = ["build.gradle.kts", "build.gradle"].map((f) => readText(join(dir, f))).find(Boolean);
      if (g) queue.push(g);
    }
  }
  return [...found];
}

function withAppliedScripts(gradleFile: string, moduleDir: string): Segment[] {
  const main = readText(gradleFile) ?? "";
  const segs: Segment[] = [{ file: gradleFile, text: main, offset: 0 }];
  let offset = main.length + 1;
  for (const m of main.matchAll(/apply\s*\(?\s*from\s*[:=]\s*["']([^"']+\.gradle(?:\.kts)?)["']/g)) {
    const file = join(moduleDir, m[1]!);
    const text = readText(file);
    if (!text) continue;
    segs.push({ file, text, offset });
    offset += text.length + 1;
  }
  return segs;
}

type Catalog = { versions: Record<string, string>; libraries: Record<string, { module: string; version?: string }> };

function readCatalog(androidDir: string): Catalog {
  const out: Catalog = { versions: {}, libraries: {} };
  const text = readText(join(androidDir, "gradle", "libs.versions.toml"));
  if (!text) return out;
  let section = "";
  for (const rawLine of text.split("\n")) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) continue;
    const sec = line.match(/^\[(\w+)\]$/);
    if (sec) {
      section = sec[1]!;
      continue;
    }
    const kv = line.match(/^([\w.-]+)\s*=\s*(.+)$/);
    if (!kv) continue;
    const key = kv[1]!;
    const val = kv[2]!.trim();
    if (section === "versions") {
      out.versions[key] = val.replace(/^["']|["']$/g, "");
    } else if (section === "libraries") {
      if (val.startsWith('"')) {
        const [g, a, v] = val.replace(/"/g, "").split(":");
        out.libraries[normAlias(key)] = { module: `${g}:${a}`, version: v };
      } else {
        const module = val.match(/module\s*=\s*"([^"]+)"/)?.[1] ??
          (() => {
            const g = val.match(/group\s*=\s*"([^"]+)"/)?.[1];
            const n = val.match(/name\s*=\s*"([^"]+)"/)?.[1];
            return g && n ? `${g}:${n}` : undefined;
          })();
        const ref = val.match(/version\.ref\s*=\s*"([^"]+)"/)?.[1];
        const direct = val.match(/version\s*=\s*"([^"]+)"/)?.[1];
        if (module) out.libraries[normAlias(key)] = { module, version: ref ? out.versions[ref] : direct };
      }
    }
  }
  return out;
}

const normAlias = (k: string) => k.replace(/[-_]/g, ".").toLowerCase();

function readGradleProps(androidDir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const text = readText(join(androidDir, "gradle.properties")) ?? "";
  for (const line of text.split("\n")) {
    const m = line.match(/^\s*([\w.]+)\s*=\s*(.+?)\s*$/);
    if (m) out[m[1]!] = m[2]!;
  }
  return out;
}

/**
 * targetSdk set by the project's own Gradle plugin (buildSrc, build-logic…), following one named constant or a
 * version-catalog entry. Plugins for tests, benchmarks and samples are ignored; undefined when plugins disagree.
 */
export function conventionSdkLevel(androidDir: string, name: "targetSdk" | "minSdk", catalog: Catalog): { value: number; file: string; line?: number } | undefined {
  const files = safeList(androidDir)
    .filter((d) => BUILD_LOGIC.test(d) && isDir(join(androidDir, d)))
    .flatMap((d) => walk(join(androidDir, d), { exts: [".kt", ".kts", ".gradle", ".java"], skipDirs: new Set(["build", ".gradle", ".git"]) }));
  const texts = files.map((f) => ({ file: f, text: readText(f) ?? "" }));
  const found: { value: number; file: string; line?: number }[] = [];
  for (const { file, text } of texts) {
    if (/test|benchmark|baselineprofile|sample|lint/i.test(basename(file))) continue;
    for (const m of text.matchAll(new RegExp(`\\b${name}(?:Version)?\\s*(?:=|\\(|\\.set\\()\\s*([^\\n)}]+)`, "g"))) {
      const raw = m[1]!.trim();
      let value = /^\d+$/.test(raw) ? +raw : undefined;
      const lib = raw.match(/libs\.versions\.([\w.]+?)\.get|findVersion\(\s*"([\w.-]+)"/);
      if (value === undefined && lib) {
        const want = normAlias((lib[1] ?? lib[2])!);
        const key = Object.keys(catalog.versions).find((k) => normAlias(k) === want);
        if (key) value = parseInt(catalog.versions[key]!, 10);
      }
      const ident = raw.match(/^(?:\w+\.)*([A-Za-z_]\w*)$/)?.[1];
      if (value === undefined && ident) {
        const all = new Set(texts.flatMap((t) => [...t.text.matchAll(new RegExp(`\\b${ident}\\b\\s*(?::\\s*Int\\s*)?=\\s*(\\d+)\\b`, "g"))].map((x) => +x[1]!)));
        if (all.size === 1) value = [...all][0];
      }
      if (value !== undefined && Number.isFinite(value)) found.push({ value, file, line: lineOf(text, m.index) });
    }
  }
  return new Set(found.map((f) => f.value)).size === 1 ? found[0] : undefined;
}

/** `flutter.targetSdkVersion` is the installed Flutter SDK's default: read it there instead of guessing. */
export function flutterSdkLevel(androidRoot: string, name: "targetSdk" | "minSdk"): number | undefined {
  const local = readText(join(androidRoot, "local.properties"));
  const sdk = local?.match(/^\s*flutter\.sdk\s*=\s*(.+?)\s*$/m)?.[1]?.replace(/\\(.)/g, "$1");
  if (!sdk) return undefined;
  const dir = join(sdk, "packages", "flutter_tools", "gradle", "src", "main");
  for (const f of ["kotlin/FlutterExtension.kt", "groovy/FlutterExtension.groovy", "groovy/flutter.groovy"]) {
    const v = readText(join(dir, f))?.match(new RegExp(`\\b${name}Version\\b\\s*(?::\\s*Int\\s*)?=\\s*(\\d+)`))?.[1];
    if (v) return +v;
  }
  return undefined;
}

/** Resolve targetSdk/minSdk from a module build file, following simple indirections. */
export function resolveSdkLevel(
  gradle: string,
  name: "targetSdk" | "minSdk",
  catalog: Catalog,
  props: Record<string, string>,
  rootGradle: string,
): { value?: number; raw?: string; line?: number; index?: number } {
  const re = new RegExp(`\\b${name}(?:Version)?\\b\\s*(?:=|\\()?\\s*([^\\n]+)`, "g");
  let m: RegExpExecArray | null;
  while ((m = re.exec(gradle))) {
    const raw = m[1]!.trim().replace(/\s*\/\/.*$/, "").replace(/[;,]$/, "").replace(/^\((.*)\)$/, "$1");
    const line = lineOf(gradle, m.index);
    const index = m.index;
    if (/^flutter\./.test(raw)) return { raw, line, index };
    const direct = raw.match(/^(\d+)\)?$/);
    if (direct) return { value: +direct[1]!, raw, line, index };
    // libs.versions.targetSdk.get().toInt()
    const cat = raw.match(/libs\.versions\.([\w.]+?)\.get\(\)/);
    if (cat) {
      const key = Object.keys(catalog.versions).find((k) => normAlias(k) === normAlias(cat[1]!));
      const v = key ? parseInt(catalog.versions[key]!, 10) : NaN;
      if (Number.isFinite(v)) return { value: v, raw, line, index };
    }
    // rootProject.ext.targetSdkVersion / project.properties["x"] / findProperty("x")
    const ident = raw.match(/([A-Za-z_][\w]*)\W*$/)?.[1] ?? raw.match(/["']([\w.]+)["']/)?.[1];
    if (ident && !/^flutter$/.test(ident)) {
      if (props[ident] && /^\d+$/.test(props[ident]!)) return { value: +props[ident]!, raw, line, index };
      const ext = rootGradle.match(new RegExp(`\\b${ident}\\s*=\\s*(\\d+)`));
      if (ext) return { value: +ext[1]!, raw, line, index };
    }
    return { raw, line, index };
  }
  return {};
}

function resolveApplicationId(gradle: string): string | undefined {
  return gradle.match(/applicationId\s*=?\s*["']([^"']+)["']/)?.[1];
}

type Dep = { coord: string; version?: string; line: number; index: number };

export function gradleDependencies(gradle: string, catalog: Catalog): Dep[] {
  const out: Dep[] = [];
  const seen = new Set<string>();
  // Literal coordinates: implementation("group:artifact:version") or 'group:artifact:version'
  const lit = /\b(?:implementation|api|compileOnly|runtimeOnly|kapt|ksp|debugImplementation|releaseImplementation)\s*\(?\s*(?:platform\()?["']([\w.-]+):([\w.-]+)(?::([^"'@]+))?/g;
  let m: RegExpExecArray | null;
  while ((m = lit.exec(gradle))) {
    const coord = `${m[1]}:${m[2]}`;
    if (seen.has(coord)) continue;
    seen.add(coord);
    out.push({ coord, version: m[3], line: lineOf(gradle, m.index), index: m.index });
  }
  // Version catalog aliases: implementation(libs.billing.ktx)
  const alias = /\b(?:implementation|api|compileOnly|runtimeOnly|kapt|ksp)\s*\(\s*libs\.([\w.]+)\s*\)/g;
  while ((m = alias.exec(gradle))) {
    const lib = catalog.libraries[normAlias(m[1]!)];
    if (!lib || seen.has(lib.module)) continue;
    seen.add(lib.module);
    out.push({ coord: lib.module, version: lib.version, line: lineOf(gradle, m.index), index: m.index });
  }
  return out;
}

function crossPlatformSdks(root: string, projectDir: string): DetectedSdk[] {
  const out: DetectedSdk[] = [];
  const pkgText = readText(join(projectDir, "package.json"));
  if (pkgText) {
    try {
      const pkg = JSON.parse(pkgText) as { dependencies?: Record<string, string> };
      for (const [name, version] of Object.entries(pkg.dependencies ?? {})) {
        const sig = findSignatureByNpm(name);
        if (sig) out.push({ id: sig.id, name, via: "npm", version, evidence: { file: rel(root, join(projectDir, "package.json")), detail: `${name}@${version}` }, filesAvailable: false });
      }
    } catch {
      /* ignore */
    }
  }
  const pub = readText(join(projectDir, "pubspec.lock"));
  if (pub) {
    const re = /^ {2}([a-z0-9_]+):\n(?:\s{4}.*\n)*?\s{4}version: "([^"]+)"/gm;
    let m: RegExpExecArray | null;
    while ((m = re.exec(pub))) {
      const sig = findSignatureByPub(m[1]!);
      if (sig) out.push({ id: sig.id, name: m[1]!, via: "pub", version: m[2], evidence: { file: rel(root, join(projectDir, "pubspec.lock")), detail: `${m[1]} (${m[2]})` }, filesAvailable: false });
    }
  }
  return out;
}

function safeList(d: string): string[] {
  try {
    return readdirSync(d);
  } catch {
    return [];
  }
}
function isDir(p: string): boolean {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/** For each declared runtime permission, the first place the app (or a dependency) shows it uses it. */
export function findPermissionUsage(permissions: string[], texts: TextSource[], deps: DetectedSdk[]): Record<string, Evidence> {
  const out: Record<string, Evidence> = {};
  const native = texts.filter((t) => /\.(kt|java)$/.test(t.file));
  const cross = texts.filter((t) => /\.(dart|[jt]sx?|mjs)$/.test(t.file));
  const codeOnly = texts.filter((t) => t.code);
  const hit = (srcs: TextSource[], patterns: RegExp[]): Evidence | undefined => {
    for (const t of srcs) {
      for (const re of patterns) {
        const m = re.exec(t.text);
        if (m) return { file: t.file, line: lineOf(t.text, m.index), detail: m[0].slice(0, 80) };
      }
    }
    return undefined;
  };
  for (const p of permissions) {
    const use = ANDROID_PERMISSION_USE_BY_NAME.get(p);
    if (!use) continue;
    let e = hit(native, use.patterns) ?? hit(cross, use.crossPatterns);
    if (!e) {
      for (const t of codeOnly) {
        const m = requestsByName(t.text, p);
        if (m) {
          e = { file: t.file, line: lineOf(t.text, m.index ?? 0), detail: m[0] };
          break;
        }
      }
    }
    if (!e) {
      const dep = deps.find((d) => use.depHint.test(d.name));
      if (dep) e = { ...dep.evidence, detail: `${dep.name} (may need ${use.label} access)` };
    }
    if (e) out[p] = e;
  }
  return out;
}
