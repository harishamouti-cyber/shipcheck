#!/usr/bin/env node
import { parseArgs } from "node:util";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { uploadReports, gitMeta } from "./upload.js";
import {
  BUILTIN_RULES,
  applyFixes,
  planFixes,
  VERSION,
  parseInput,
  runRules,
  toMarkdown,
  toSarif,
  toText,
  type MacDistribution,
  type Platform,
  type ScanReport,
} from "@shipcheck/core";

const HELP = `
ShipCheck ${VERSION} — catch App Store & Google Play rejections before you submit.

Usage
  npx shipcheck [path] [options]
  npx shipcheck fix [path] [--write]   Fix what can be fixed safely; list the rest
  npx shipcheck init [path] [--force]  Add the GitHub Action workflow to this repo

  path            Project folder (Xcode, Android, Flutter, React Native, Expo), .ipa, .apk, .aab,
                  a macOS .app (or a .zip of one) or .pkg. Default: .

Options
  -f, --format    text | json | markdown | sarif   (default: text)
  -o, --output    Write the report to a file instead of stdout
      --sarif     Also write a SARIF file to this path (for GitHub code scanning)
  -p, --platform  ios | macos | android   Only scan one platform of a multi-platform repo
      --distribution  app-store | direct   macOS: Mac App Store rules (default), or
                  direct download (Developer ID, hardened runtime, notarization).
                  Default: .shipcheck/config.json, else the app's signing certificate, else app-store
      --outside-store Same as --distribution direct
      --fail-on   blocker | warning | never   Exit 1 when findings at this level exist (default: blocker)
      --disable   Comma-separated rule IDs to skip
      --rules     List all built-in rules and exit

Dashboard upload (opt-in; sends scan results only, never source code)
      --upload    Upload results to your ShipCheck dashboard
      --token     Organization API token (or set SHIPCHECK_TOKEN; preferred)
      --api-url   Dashboard URL (or set SHIPCHECK_API_URL)
      --app-name  Display name for an app the dashboard hasn't seen yet
  -v, --version   Print version
  -h, --help      Show this help

Exit codes: 0 = ok, 1 = findings at --fail-on level, 2 = scan error.
Nothing leaves your machine unless you pass --upload: the scan runs locally and never uploads code.
`;

async function main(): Promise<number> {
  let args;
  try {
    args = parseArgs({
      allowPositionals: true,
      options: {
        format: { type: "string", short: "f", default: "text" },
        output: { type: "string", short: "o" },
        sarif: { type: "string" },
        platform: { type: "string", short: "p" },
        distribution: { type: "string" },
        "outside-store": { type: "boolean" },
        "fail-on": { type: "string", default: "blocker" },
        disable: { type: "string" },
        rules: { type: "boolean" },
        upload: { type: "boolean" },
        token: { type: "string" },
        "api-url": { type: "string" },
        "app-name": { type: "string" },
        version: { type: "boolean", short: "v" },
        write: { type: "boolean" },
        force: { type: "boolean" },
        help: { type: "boolean", short: "h" },
      },
    });
  } catch (e) {
    process.stderr.write(`${(e as Error).message}\n${HELP}`);
    return 2;
  }
  const o = args.values;
  if (o.help) return print(HELP), 0;
  if (o.version) return print(VERSION), 0;
  if (o.rules) {
    for (const r of BUILTIN_RULES) print(`${r.id.padEnd(14)} ${r.severity.padEnd(8)} ${r.platform.padEnd(8)} ${r.title}`);
    return 0;
  }
  const format = String(o.format);
  if (!["text", "json", "markdown", "sarif"].includes(format)) return fail(`Unknown --format ${format}`);
  const failOn = String(o["fail-on"]);
  if (!["blocker", "warning", "never"].includes(failOn)) return fail(`Unknown --fail-on ${failOn}`);
  const platform = o.platform as Platform | undefined;
  if (platform && platform !== "ios" && platform !== "macos" && platform !== "android") return fail(`Unknown --platform ${platform}`);
  const distribution = o["outside-store"] ? "direct" : (o.distribution as MacDistribution | undefined);
  if (distribution && distribution !== "app-store" && distribution !== "direct") return fail(`Unknown --distribution ${distribution} (use app-store or direct)`);

  if (args.positionals[0] === "init") return runInit(args.positionals[1] ?? ".", { force: !!o.force, distribution });
  if (args.positionals[0] === "fix") return runFix(args.positionals[1] ?? ".", { platform, distribution, write: !!o.write });
  const target = args.positionals[0] ?? ".";
  const token = o.token ? String(o.token) : process.env.SHIPCHECK_TOKEN;
  const apiUrl = o["api-url"] ? String(o["api-url"]) : process.env.SHIPCHECK_API_URL;
  if (o.upload) {
    if (!token) return fail("--upload needs an API token: set SHIPCHECK_TOKEN (create one in the dashboard under Settings → API tokens)");
    if (!apiUrl) return fail("--upload needs the dashboard URL: set SHIPCHECK_API_URL or pass --api-url");
    // Tokens only travel over HTTPS, except to a dashboard running on this machine.
    if (!/^https:\/\//.test(apiUrl) && !/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/.test(apiUrl))
      return fail(`--api-url must start with https:// (got ${apiUrl})`);
  }
  let reports: ScanReport[];
  try {
    const disabled = o.disable ? String(o.disable).split(",").map((s) => s.trim()) : undefined;
    reports = parseInput(target, { platform, distribution }).map((facts) => runRules(facts, { disabled }));
  } catch (e) {
    return fail((e as Error).message);
  }

  const body =
    format === "json" ? JSON.stringify(reports.length === 1 ? reports[0] : reports, null, 2)
    : format === "markdown" ? toMarkdown(reports)
    : format === "sarif" ? JSON.stringify(toSarif(reports), null, 2)
    : toText(reports);

  if (o.output) writeFileSync(String(o.output), body + "\n");
  else print(body);
  if (o.sarif) writeFileSync(String(o.sarif), JSON.stringify(toSarif(reports), null, 2) + "\n");

  if (o.upload && token && apiUrl) {
    try {
      const meta = { source: "cli" as const, ...gitMeta(target), appName: o["app-name"] ? String(o["app-name"]) : undefined };
      const result = await uploadReports(reports, { apiUrl, token, meta });
      for (const s of result.scans) process.stderr.write(`shipcheck: uploaded → ${s.url ?? s.scanId}\n`);
    } catch (e) {
      // The scan result still decides the exit code; a failed upload is reported, not hidden.
      process.stderr.write(`shipcheck: ${(e as Error).message}\n`);
      if (failOn !== "never") return 2;
    }
  }

  const blockers = reports.reduce((n, r) => n + r.summary.blocker, 0);
  const warnings = reports.reduce((n, r) => n + r.summary.warning, 0);
  if (failOn === "blocker" && blockers) return 1;
  if (failOn === "warning" && (blockers || warnings)) return 1;
  return 0;
}

/**
 * `shipcheck fix`: show (or with --write, apply) the mechanical fixes, then list what needs a person.
 * Exit 0 when nothing is left that blocks, 1 when blockers remain after the fixes.
 */
function runFix(target: string, opts: { platform?: Platform; distribution?: MacDistribution; write: boolean }): number {
  let total = 0;
  let blockersLeft = 0;
  try {
    for (const facts of parseInput(target, { platform: opts.platform, distribution: opts.distribution })) {
      const report = runRules(facts);
      const plan = planFixes(facts, report);
      print(`\nShipCheck fix · ${facts.platform}${facts.module ? ` (${facts.module})` : ""} · ${facts.bundleId ?? facts.root}`);
      if (plan.actions.length) {
        print(opts.write ? "\n  Fixed:" : "\n  Can fix (run again with --write):");
        for (const a of plan.actions) {
          print(`    ${opts.write ? "✔" : "•"} ${a.summary}  [${a.ruleId}]  ${a.kind === "create" ? "new " : ""}${a.file}`);
          for (const n of a.notes) print(`        – ${n}`);
        }
        if (opts.write) applyFixes(facts.root, plan.actions);
        total += plan.actions.length;
      } else print("\n  Nothing ShipCheck can fix automatically.");
      if (plan.manual.length) {
        print("\n  Needs you:");
        for (const m of plan.manual) {
          const sev = report.findings.find((f) => f.ruleId === m.ruleId && f.message === m.message)?.severity ?? "info";
          if (sev === "blocker") blockersLeft++;
          print(`    ${sev === "blocker" ? "✖" : sev === "warning" ? "▲" : "●"} ${m.ruleId}  ${m.message}${m.where ? `\n        at ${m.where}` : ""}\n        Fix: ${m.fix}`);
        }
      }
    }
  } catch (e) {
    return fail((e as Error).message);
  }
  print(`\n${opts.write ? `Applied ${total} fix${total === 1 ? "" : "es"}.` : total ? `${total} fix${total === 1 ? "" : "es"} ready: run \`npx shipcheck fix ${target} --write\`.` : ""} ${blockersLeft ? `${blockersLeft} blocker${blockersLeft === 1 ? "" : "s"} still need${blockersLeft === 1 ? "s" : ""} you.` : ""}`.trim());
  return blockersLeft ? 1 : 0;
}

/** `shipcheck init`: write .github/workflows/shipcheck.yml for the apps found in this repo. */
function runInit(target: string, opts: { force: boolean; distribution?: MacDistribution }): number {
  const root = resolve(target);
  let found: { platform: Platform; distribution?: MacDistribution }[];
  try {
    found = parseInput(root, { distribution: opts.distribution }).map((f) => ({ platform: f.platform, distribution: f.macos?.distribution }));
  } catch (e) {
    return fail(`${(e as Error).message} Run init from your app's repository root (or pass its path).`);
  }
  const file = join(root, ".github", "workflows", "shipcheck.yml");
  if (existsSync(file) && !opts.force) return fail(`${relative(process.cwd(), file) || file} already exists. Pass --force to replace it.`);
  const platforms = [...new Set(found.map((f) => f.platform))];
  const direct = found.some((f) => f.platform === "macos" && f.distribution === "direct");
  const matrix = platforms.length > 1;
  const yml = [
    "# ShipCheck: App Store and Google Play checks on every pull request.",
    "name: ShipCheck",
    "on: [pull_request]",
    "",
    "permissions:",
    "  contents: read",
    "  pull-requests: write     # one PR comment per app",
    "  security-events: write   # code scanning alerts (public repos, or GitHub code scanning)",
    "",
    "jobs:",
    "  shipcheck:",
    "    runs-on: ubuntu-latest   # no Mac runner needed",
    ...(matrix ? ["    strategy:", "      fail-fast: false", "      matrix:", `        platform: [${platforms.join(", ")}]`] : []),
    "    steps:",
    "      - uses: actions/checkout@v6",
    "      - uses: shipcheck/action@v1",
    ...(matrix || direct ? ["        with:"] : []),
    ...(matrix ? ["          platform: ${{ matrix.platform }}"] : []),
    ...(direct ? ["          distribution: direct   # Mac app sold outside the Mac App Store"] : []),
    "",
  ].join("\n");
  mkdirSync(join(root, ".github", "workflows"), { recursive: true });
  writeFileSync(file, yml);
  print(`Wrote ${relative(process.cwd(), file) || file} for ${platforms.map((p) => (p === "ios" ? "iOS" : p === "macos" ? "macOS" : "Android")).join(" + ")}.`);
  print("Next: commit it and open a pull request. ShipCheck comments on the PR with a Ship Score and the exact lines to fix.");
  print("Private repo without GitHub code scanning? Add `upload-sarif: false` under `with:`.");
  return 0;
}

function print(s: string) {
  process.stdout.write(s + "\n");
}
function fail(msg: string): number {
  process.stderr.write(`shipcheck: ${msg}\n`);
  return 2;
}

main().then(
  (code) => (process.exitCode = code),
  (e) => {
    process.stderr.write(`shipcheck: ${(e as Error).message}\n`);
    process.exitCode = 2;
  },
);
