import { spawnSync } from "node:child_process";
import { statSync } from "node:fs";
import { dirname } from "node:path";
import { toUploadPayload, type ScanReport, type UploadMeta, type UploadResult } from "@shipcheck/core";

export type UploadOptions = { apiUrl: string; token: string; meta: UploadMeta };

/** Opt-in: send scan results (never source code) to a ShipCheck dashboard. */
export async function uploadReports(reports: ScanReport[], opts: UploadOptions): Promise<UploadResult> {
  const url = `${opts.apiUrl.replace(/\/$/, "")}/api/v1/scans`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${opts.token}`, "user-agent": "shipcheck-cli" },
    body: JSON.stringify(toUploadPayload(reports, opts.meta)),
    signal: AbortSignal.timeout(30_000),
  });
  const text = await res.text();
  let body: { error?: string } & Partial<UploadResult> = {};
  try {
    body = JSON.parse(text);
  } catch {
    // keep the raw status below
  }
  if (!res.ok) throw new Error(`upload failed (${res.status}): ${body.error ?? text.slice(0, 200)}`);
  return { scans: body.scans ?? [] };
}

/** Commit, branch and repo from CI env vars, falling back to local git. Nothing is sent unless --upload is set. */
export function gitMeta(target: string): Pick<UploadMeta, "commitSha" | "branch" | "repo"> {
  const env = process.env;
  let cwd = target;
  try {
    if (!statSync(target).isDirectory()) cwd = dirname(target);
  } catch {
    cwd = process.cwd();
  }
  const git = (...args: string[]) => {
    const r = spawnSync("git", args, { cwd, encoding: "utf8", timeout: 5000 });
    return r.status === 0 ? r.stdout.trim() || undefined : undefined;
  };
  const commitSha = env.GITHUB_SHA ?? git("rev-parse", "HEAD");
  const branch = env.GITHUB_HEAD_REF || env.GITHUB_REF_NAME || git("rev-parse", "--abbrev-ref", "HEAD");
  const repo = env.GITHUB_REPOSITORY;
  return { commitSha, branch: branch === "HEAD" ? undefined : branch, repo };
}
