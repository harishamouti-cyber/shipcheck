import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { applyBaseline, loadBaseline, parseInput, runRules, toMarkdown, toSarif, type MacDistribution, type Platform, type ScanReport } from "@okayed/core";
import { annotations, fitComment, rebaseEvidence, upsertComment } from "./github.js";
import { uploadReports } from "./upload.js";

const env = (k: string, d = "") => process.env[k] ?? d;

function setOutput(name: string, value: string | number) {
  const file = env("GITHUB_OUTPUT");
  if (file) appendFileSync(file, `${name}=${value}\n`);
  else process.stdout.write(`[output] ${name}=${value}\n`);
}

async function main(): Promise<void> {
  const workspace = env("GITHUB_WORKSPACE", process.cwd());
  const inputPath = env("SC_PATH", ".") || ".";
  const target = resolve(workspace, inputPath);
  const platform = (env("SC_PLATFORM") || undefined) as Platform | undefined;
  const failOn = env("SC_FAIL_ON", "blocker");
  const dist = env("SC_DISTRIBUTION");
  const distribution = dist === "direct" || dist === "app-store" ? (dist as MacDistribution) : undefined;
  const disabled = env("SC_DISABLE").split(",").map((s) => s.trim()).filter(Boolean);

  let reports: ScanReport[];
  try {
    // Accepted findings (.okayed/baseline.json in the scanned folder, else the repo root) are shown but don't fail the check.
    const baseline = loadBaseline(target) ?? loadBaseline(workspace);
    reports = parseInput(target, { platform, distribution }).map((facts) => applyBaseline(runRules(facts, { disabled }), baseline));
  } catch (e) {
    process.stdout.write(`::error title=Okayed::${(e as Error).message}\n`);
    process.exitCode = 1;
    return;
  }
  reports = rebaseEvidence(reports, relative(workspace, target));

  // ---- reports
  const key = `${inputPath}${platform ? `:${platform}` : ""}`;
  const marker = `<!-- okayed-report:${key} -->`;
  let markdown = toMarkdown(reports).replace("<!-- okayed-report -->", marker);
  const sarifFile = join(env("RUNNER_TEMP", workspace), `okayed-${key.replace(/[^\w.-]+/g, "_")}.sarif`);
  writeFileSync(sarifFile, JSON.stringify(toSarif(reports), null, 2));

  const summaryFile = env("GITHUB_STEP_SUMMARY");
  if (summaryFile) appendFileSync(summaryFile, markdown.replace(marker, "") + "\n");

  if (env("SC_ANNOTATIONS", "true") === "true") for (const line of annotations(reports)) process.stdout.write(line + "\n");

  // ---- outputs
  const blockers = reports.reduce((n, r) => n + r.summary.blocker, 0);
  const warnings = reports.reduce((n, r) => n + r.summary.warning, 0);
  const verdict = reports.some((r) => r.summary.verdict === "RED") ? "RED" : reports.some((r) => r.summary.verdict === "YELLOW") ? "YELLOW" : "GREEN";
  setOutput("verdict", verdict);
  setOutput("score", Math.min(...reports.map((r) => r.summary.score)));
  setOutput("blockers", blockers);
  setOutput("warnings", warnings);
  setOutput("sarif-file", sarifFile);
  setOutput("category", key.replace(/[^\w.-]+/g, "_"));
  const failed = (failOn === "blocker" && blockers > 0) || (failOn === "warning" && blockers + warnings > 0);
  setOutput("failed", failed ? "true" : "false");

  for (const r of reports) {
    process.stdout.write(`Okayed ${r.facts.platform}${r.facts.module ? ` (${r.facts.module})` : ""}: ${r.summary.verdict} ${r.summary.score}/100 — ${r.summary.blocker} blocker, ${r.summary.warning} warning, ${r.summary.info} info\n`);
  }

  // ---- opt-in dashboard upload (results only, never source code)
  if (env("SC_UPLOAD") === "true") {
    const links = await upload(reports);
    const label = (i: number) => (links.length > 1 ? `scan ${i + 1}` : "view this scan");
    if (links.length) markdown += `\n\n**Okayed dashboard:** ${links.map((u, i) => `[${label(i)}](${u})`).join(" · ")}`;
  }

  // ---- PR comment
  if (env("SC_COMMENT", "true") !== "true") return;
  const prNumber = pullRequestNumber();
  if (!prNumber) {
    process.stdout.write("Not a pull request event; skipping PR comment.\n");
    return;
  }
  const token = env("SC_TOKEN");
  if (!token) {
    process.stdout.write("::warning title=Okayed::No token available; skipping PR comment.\n");
    return;
  }
  try {
    const result = await upsertComment(
      { apiUrl: env("GITHUB_API_URL", "https://api.github.com"), repo: env("GITHUB_REPOSITORY"), issueNumber: prNumber, token, marker },
      fitComment(markdown),
    );
    process.stdout.write(`PR comment ${result}.\n`);
  } catch (e) {
    // Fork PRs get a read-only token; don't fail the check over the comment.
    process.stdout.write(`::warning title=Okayed::Could not post the PR comment (${(e as Error).message.slice(0, 200)}). Add "permissions: pull-requests: write" to the workflow. Results are still in the job summary.\n`);
  }
}

async function upload(reports: ScanReport[]): Promise<string[]> {
  const apiToken = env("SC_API_TOKEN");
  const apiUrl = env("SC_API_URL");
  if (!apiToken || !apiUrl) {
    process.stdout.write("::warning title=Okayed::upload is on but api-token or api-url is empty; skipping the dashboard upload.\n");
    return [];
  }
  process.stdout.write(`::add-mask::${apiToken}\n`);
  if (!/^https:\/\//.test(apiUrl) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(apiUrl)) {
    process.stdout.write("::warning title=Okayed::api-url must start with https://; skipping the dashboard upload.\n");
    return [];
  }
  try {
    const result = await uploadReports(reports, apiUrl, apiToken, {
      source: "action",
      commitSha: headSha() ?? (env("GITHUB_SHA") || undefined),
      branch: env("GITHUB_HEAD_REF") || env("GITHUB_REF_NAME") || undefined,
      repo: env("GITHUB_REPOSITORY") || undefined,
      prNumber: pullRequestNumber(),
    });
    const links = result.scans.map((s) => s.url).filter((u): u is string => Boolean(u));
    process.stdout.write(`Uploaded ${result.scans.length} scan(s) to the Okayed dashboard.\n`);
    return links;
  } catch (e) {
    // A dashboard outage must not block merges; the scan result still decides the check.
    process.stdout.write(`::warning title=Okayed::Dashboard upload failed (${(e as Error).message.slice(0, 200)}).\n`);
    return [];
  }
}

function headSha(): string | undefined {
  const path = env("GITHUB_EVENT_PATH");
  if (!path) return undefined;
  try {
    return (JSON.parse(readFileSync(path, "utf8")) as { pull_request?: { head?: { sha?: string } } }).pull_request?.head?.sha;
  } catch {
    return undefined;
  }
}

function pullRequestNumber(): number | undefined {
  const path = env("GITHUB_EVENT_PATH");
  if (!path) return undefined;
  try {
    const ev = JSON.parse(readFileSync(path, "utf8")) as { pull_request?: { number?: number }; issue?: { number?: number; pull_request?: unknown } };
    return ev.pull_request?.number ?? (ev.issue?.pull_request ? ev.issue.number : undefined);
  } catch {
    return undefined;
  }
}

main().catch((e) => {
  process.stdout.write(`::error title=Okayed::${(e as Error).stack ?? e}\n`);
  process.exitCode = 1;
});
