#!/usr/bin/env node
import { parseArgs } from "node:util";
import { writeFileSync } from "node:fs";
import {
  BUILTIN_RULES,
  VERSION,
  parseInput,
  runRules,
  toMarkdown,
  toSarif,
  toText,
  type Platform,
  type ScanReport,
} from "@shipcheck/core";

const HELP = `
ShipCheck ${VERSION} — catch App Store & Google Play rejections before you submit.

Usage
  npx shipcheck [path] [options]

  path            Project folder (Xcode, Android, Flutter, React Native), .ipa or .apk. Default: .

Options
  -f, --format    text | json | markdown | sarif   (default: text)
  -o, --output    Write the report to a file instead of stdout
      --sarif     Also write a SARIF file to this path (for GitHub code scanning)
  -p, --platform  ios | android   Only scan one side of a cross-platform repo
      --fail-on   blocker | warning | never   Exit 1 when findings at this level exist (default: blocker)
      --disable   Comma-separated rule IDs to skip
      --rules     List all built-in rules and exit
  -v, --version   Print version
  -h, --help      Show this help

Exit codes: 0 = ok, 1 = findings at --fail-on level, 2 = scan error.
Nothing leaves your machine: the scan runs locally and uploads no code.
`;

function main(): number {
  let args;
  try {
    args = parseArgs({
      allowPositionals: true,
      options: {
        format: { type: "string", short: "f", default: "text" },
        output: { type: "string", short: "o" },
        sarif: { type: "string" },
        platform: { type: "string", short: "p" },
        "fail-on": { type: "string", default: "blocker" },
        disable: { type: "string" },
        rules: { type: "boolean" },
        version: { type: "boolean", short: "v" },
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
  if (platform && platform !== "ios" && platform !== "android") return fail(`Unknown --platform ${platform}`);

  const target = args.positionals[0] ?? ".";
  let reports: ScanReport[];
  try {
    const disabled = o.disable ? String(o.disable).split(",").map((s) => s.trim()) : undefined;
    reports = parseInput(target, { platform }).map((facts) => runRules(facts, { disabled }));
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

  const blockers = reports.reduce((n, r) => n + r.summary.blocker, 0);
  const warnings = reports.reduce((n, r) => n + r.summary.warning, 0);
  if (failOn === "blocker" && blockers) return 1;
  if (failOn === "warning" && (blockers || warnings)) return 1;
  return 0;
}

function print(s: string) {
  process.stdout.write(s + "\n");
}
function fail(msg: string): number {
  process.stderr.write(`shipcheck: ${msg}\n`);
  return 2;
}

process.exitCode = main();
