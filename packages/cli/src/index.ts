#!/usr/bin/env node
import { parseArgs } from "node:util";
import { existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { ruleLookup, serveMcp } from "./mcp.js";
import { uploadReports, gitMeta } from "./upload.js";
import {
  BUILTIN_RULES,
  applyFixes,
  acceptFindings,
  applyBaseline,
  deadlines,
  loadBaseline,
  planFixes,
  privacyDraft,
  reviewNotes,
  VERSION,
  parseInput,
  runRules,
  toJunit,
  toMarkdown,
  toSarif,
  toText,
  type MacDistribution,
  type Platform,
  type ScanReport,
} from "@okayed/core";

const HELP = `
Okayed ${VERSION} — catch App Store & Google Play rejections before you submit.

Usage
  npx okayed [path] [options]
  npx okayed fix [path] [--write]   Fix what can be fixed safely; list the rest
  npx okayed init [path] [--force]  Add the GitHub Action workflow to this repo
  npx okayed privacy [path] [--write]   Draft the App Privacy label / Play Data safety answers from the build
  npx okayed notes [path] [--write]     Draft App Review notes (demo account, entitlements, AI, deletion…)
  npx okayed deadlines [path]           Store requirement dates that affect this app
  npx okayed baseline [path] --reason "why" [--rule ID]   Accept current findings; CI then fails only on new ones
  npx okayed rules [query]              Look up rules by ID, ITMS code, guideline or words
  npx okayed mcp                        Run as an MCP server for AI coding tools (Claude Code, Cursor…)

  path            Project folder (Xcode, Android, Flutter, React Native, Expo), .ipa, .apk, .aab,
                  a macOS .app (or a .zip of one) or .pkg. Default: .

Options
  -f, --format    text | json | markdown | sarif | junit   (default: text)
  -o, --output    Write the report to a file instead of stdout
      --sarif     Also write a SARIF file to this path (for GitHub code scanning)
  -p, --platform  ios | macos | android   Only scan one platform of a multi-platform repo
      --distribution  app-store | direct   macOS: Mac App Store rules (default), or
                  direct download (Developer ID, hardened runtime, notarization).
                  Default: .okayed/config.json, else the app's signing certificate, else app-store
      --outside-store Same as --distribution direct
      --fail-on   blocker | warning | never   Exit 1 when findings at this level exist (default: blocker)
      --disable   Comma-separated rule IDs to skip
      --no-baseline  Ignore .okayed/baseline.json and show every finding
      --rules     List all built-in rules and exit

Dashboard upload (opt-in; sends scan results only, never source code)
      --upload    Upload results to your Okayed dashboard
      --token     Organization API token (or set OKAYED_TOKEN; preferred)
      --api-url   Dashboard URL (or set OKAYED_API_URL)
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
        reason: { type: "string" },
        rule: { type: "string" },
        "no-baseline": { type: "boolean" },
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
  if (!["text", "json", "markdown", "sarif", "junit"].includes(format)) return fail(`Unknown --format ${format}`);
  const failOn = String(o["fail-on"]);
  if (!["blocker", "warning", "never"].includes(failOn)) return fail(`Unknown --fail-on ${failOn}`);
  const platform = o.platform as Platform | undefined;
  if (platform && platform !== "ios" && platform !== "macos" && platform !== "android") return fail(`Unknown --platform ${platform}`);
  const distribution = o["outside-store"] ? "direct" : (o.distribution as MacDistribution | undefined);
  if (distribution && distribution !== "app-store" && distribution !== "direct") return fail(`Unknown --distribution ${distribution} (use app-store or direct)`);

  const command = args.positionals[0];
  if (command === "privacy" || command === "notes" || command === "deadlines" || command === "baseline")
    return runAssist(command, args.positionals[1] ?? ".", { platform, distribution, write: !!o.write, reason: o.reason ? String(o.reason) : undefined, rule: o.rule ? String(o.rule) : undefined });
  if (command === "mcp") return serveMcp();
  if (command === "rules") return print(ruleLookup(args.positionals.slice(1).join(" ") || undefined)), 0;
  if (args.positionals[0] === "init") return runInit(args.positionals[1] ?? ".", { force: !!o.force, distribution });
  if (args.positionals[0] === "fix") return runFix(args.positionals[1] ?? ".", { platform, distribution, write: !!o.write });
  const target = args.positionals[0] ?? ".";
  const token = o.token ? String(o.token) : process.env.OKAYED_TOKEN;
  const apiUrl = o["api-url"] ? String(o["api-url"]) : process.env.OKAYED_API_URL;
  if (o.upload) {
    if (!token) return fail("--upload needs an API token: set OKAYED_TOKEN (create one in the dashboard under Settings → API tokens)");
    if (!apiUrl) return fail("--upload needs the dashboard URL: set OKAYED_API_URL or pass --api-url");
    // Tokens only travel over HTTPS, except to a dashboard running on this machine.
    if (!/^https:\/\//.test(apiUrl) && !/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/.test(apiUrl))
      return fail(`--api-url must start with https:// (got ${apiUrl})`);
  }
  let reports: ScanReport[];
  try {
    const disabled = o.disable ? String(o.disable).split(",").map((s) => s.trim()) : undefined;
    const baseline = o["no-baseline"] ? undefined : baselineFor(target);
    reports = parseInput(target, { platform, distribution }).map((facts) => applyBaseline(runRules(facts, { disabled }), baseline));
  } catch (e) {
    return fail((e as Error).message);
  }

  const body =
    format === "json" ? JSON.stringify(reports.length === 1 ? reports[0] : reports, null, 2)
    : format === "markdown" ? toMarkdown(reports)
    : format === "junit" ? toJunit(reports)
    : format === "sarif" ? JSON.stringify(toSarif(reports), null, 2)
    : toText(reports);

  if (o.output) writeFileSync(String(o.output), body + "\n");
  else print(body);
  if (o.sarif) writeFileSync(String(o.sarif), JSON.stringify(toSarif(reports), null, 2) + "\n");

  if (o.upload && token && apiUrl) {
    try {
      const meta = { source: "cli" as const, ...gitMeta(target), appName: o["app-name"] ? String(o["app-name"]) : undefined };
      const result = await uploadReports(reports, { apiUrl, token, meta });
      for (const s of result.scans) process.stderr.write(`okayed: uploaded → ${s.url ?? s.scanId}\n`);
    } catch (e) {
      // The scan result still decides the exit code; a failed upload is reported, not hidden.
      process.stderr.write(`okayed: ${(e as Error).message}\n`);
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
 * `okayed fix`: show (or with --write, apply) the mechanical fixes, then list what needs a person.
 * Exit 0 when nothing is left that blocks, 1 when blockers remain after the fixes.
 */
function runFix(target: string, opts: { platform?: Platform; distribution?: MacDistribution; write: boolean }): number {
  let total = 0;
  let blockersLeft = 0;
  try {
    for (const facts of parseInput(target, { platform: opts.platform, distribution: opts.distribution })) {
      const report = runRules(facts);
      const plan = planFixes(facts, report);
      print(`\nOkayed fix · ${facts.platform}${facts.module ? ` (${facts.module})` : ""} · ${facts.bundleId ?? facts.root}`);
      if (plan.actions.length) {
        print(opts.write ? "\n  Fixed:" : "\n  Can fix (run again with --write):");
        for (const a of plan.actions) {
          print(`    ${opts.write ? "✔" : "•"} ${a.summary}  [${a.ruleId}]  ${a.kind === "create" ? "new " : ""}${a.file}`);
          for (const n of a.notes) print(`        – ${n}`);
        }
        if (opts.write) applyFixes(facts.root, plan.actions);
        total += plan.actions.length;
      } else print("\n  Nothing Okayed can fix automatically.");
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
  print(`\n${opts.write ? `Applied ${total} fix${total === 1 ? "" : "es"}.` : total ? `${total} fix${total === 1 ? "" : "es"} ready: run \`npx okayed fix ${target} --write\`.` : ""} ${blockersLeft ? `${blockersLeft} blocker${blockersLeft === 1 ? "" : "s"} still need${blockersLeft === 1 ? "s" : ""} you.` : ""}`.trim());
  return blockersLeft ? 1 : 0;
}

/** The folder whose .okayed/ files apply: the scanned project folder, or the current folder when a built file is scanned. */
function okayedDir(target: string): string {
  const abs = resolve(target);
  return existsSync(abs) && statSync(abs).isDirectory() && !/\.app$/.test(abs) ? abs : process.cwd();
}
function baselineFor(target: string) {
  return loadBaseline(okayedDir(target));
}

/** `okayed privacy | notes | deadlines | baseline`. */
function runAssist(command: "privacy" | "notes" | "deadlines" | "baseline", target: string, opts: { platform?: Platform; distribution?: MacDistribution; write: boolean; reason?: string; rule?: string }): number {
  if (command === "baseline" && !opts.reason?.trim()) return fail('okayed baseline needs --reason "why these are OK" (everyone on the team sees it).');
  const dir = okayedDir(target);
  try {
    const all = parseInput(target, { platform: opts.platform, distribution: opts.distribution });
    const many = all.length > 1;
    for (const facts of all) {
      const suffix = many ? `-${facts.platform}${facts.module ? `-${facts.module}` : ""}` : "";
      const save = (name: string, text: string) => {
        const file = join(dir, ".okayed", `${name}${suffix}.md`);
        mkdirSync(join(dir, ".okayed"), { recursive: true });
        writeFileSync(file, text);
        print(`Wrote ${relative(process.cwd(), file)}`);
      };
      if (command === "privacy") {
        const d = privacyDraft(facts);
        if (!d) return fail("Nothing to draft: no iOS, macOS or Android app found.");
        opts.write ? save(d.store === "app_store" ? "app-privacy-draft" : "data-safety-draft", d.markdown) : print(d.markdown);
      } else if (command === "notes") {
        const n = reviewNotes(facts);
        opts.write ? save("review-notes", n.markdown) : print(n.markdown);
      } else if (command === "deadlines") {
        const list = deadlines(facts);
        print(`\nStore deadlines · ${facts.platform}${facts.module ? ` (${facts.module})` : ""} · ${facts.bundleId ?? ""}`);
        if (!list.length) print("  No dated store requirements apply to this app.");
        for (const d of list) print(`  ${d.status === "overdue" ? "✖ OVERDUE " : d.status === "due" ? "▲ DUE SOON" : d.status === "upcoming" ? "● UPCOMING" : d.status === "check" ? "? CHECK   " : "✔ OK      "} ${d.date}  ${d.title}\n      ${d.detail}${d.url ? `\n      ${d.url}` : ""}`);
      } else {
        const report = runRules(facts);
        const pick = opts.rule ? report.findings.filter((f) => f.ruleId === opts.rule) : report.findings;
        const r = acceptFindings(dir, pick, opts.reason!.trim());
        print(`Accepted ${r.added} finding${r.added === 1 ? "" : "s"} of ${pick.length} in .okayed/baseline.json. Blockers expire after 180 days. Commit the file and review changes to it like code.`);
      }
    }
  } catch (e) {
    return fail((e as Error).message);
  }
  return 0;
}

/** `okayed init`: write .github/workflows/okayed.yml for the apps found in this repo. */
function runInit(target: string, opts: { force: boolean; distribution?: MacDistribution }): number {
  const root = resolve(target);
  let found: { platform: Platform; distribution?: MacDistribution }[];
  try {
    found = parseInput(root, { distribution: opts.distribution }).map((f) => ({ platform: f.platform, distribution: f.macos?.distribution }));
  } catch (e) {
    return fail(`${(e as Error).message} Run init from your app's repository root (or pass its path).`);
  }
  const file = join(root, ".github", "workflows", "okayed.yml");
  if (existsSync(file) && !opts.force) return fail(`${relative(process.cwd(), file) || file} already exists. Pass --force to replace it.`);
  const platforms = [...new Set(found.map((f) => f.platform))];
  const direct = found.some((f) => f.platform === "macos" && f.distribution === "direct");
  const matrix = platforms.length > 1;
  const yml = [
    "# Okayed: App Store and Google Play checks on every pull request.",
    "name: Okayed",
    "on: [pull_request]",
    "",
    "permissions:",
    "  contents: read",
    "  pull-requests: write     # one PR comment per app",
    "  security-events: write   # code scanning alerts (public repos, or GitHub code scanning)",
    "",
    "jobs:",
    "  okayed:",
    "    runs-on: ubuntu-latest   # no Mac runner needed",
    ...(matrix ? ["    strategy:", "      fail-fast: false", "      matrix:", `        platform: [${platforms.join(", ")}]`] : []),
    "    steps:",
    "      - uses: actions/checkout@v6",
    "      - uses: useokayed/action@v1",
    ...(matrix || direct ? ["        with:"] : []),
    ...(matrix ? ["          platform: ${{ matrix.platform }}"] : []),
    ...(direct ? ["          distribution: direct   # Mac app sold outside the Mac App Store"] : []),
    "",
  ].join("\n");
  mkdirSync(join(root, ".github", "workflows"), { recursive: true });
  writeFileSync(file, yml);
  print(`Wrote ${relative(process.cwd(), file) || file} for ${platforms.map((p) => (p === "ios" ? "iOS" : p === "macos" ? "macOS" : "Android")).join(" + ")}.`);
  print("Next: commit it and open a pull request. Okayed comments on the PR with a Ship Score and the exact lines to fix.");
  print("Private repo without GitHub code scanning? Add `upload-sarif: false` under `with:`.");
  return 0;
}

function print(s: string) {
  process.stdout.write(s + "\n");
}
function fail(msg: string): number {
  process.stderr.write(`okayed: ${msg}\n`);
  return 2;
}

main().then(
  (code) => (process.exitCode = code),
  (e) => {
    process.stderr.write(`okayed: ${(e as Error).message}\n`);
    process.exitCode = 2;
  },
);
