import type { ScanReport } from "@shipcheck/core";

/** Escape data for a GitHub workflow command (::error file=...::message). */
function escData(s: string): string {
  return s.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
}
function escProp(s: string): string {
  return escData(s).replace(/:/g, "%3A").replace(/,/g, "%2C");
}

const LEVEL = { blocker: "error", warning: "warning", info: "notice" } as const;

/** Built files (.ipa/.apk/.aab): their evidence paths point inside the archive, not at repo files. */
export function isBuiltFile(r: ScanReport): boolean {
  return r.facts.inputKind === "ipa" || r.facts.inputKind === "apk" || r.facts.inputKind === "aab";
}

/** Workflow commands that show findings inline on the PR diff. Only findings with a file are annotated. */
export function annotations(reports: ScanReport[], max = 50): string[] {
  const out: string[] = [];
  for (const r of reports) {
    const isArchive = isBuiltFile(r);
    for (const f of r.findings) {
      const e = f.evidence.find((x) => x.file);
      if (!e?.file || isArchive) continue;
      const props = [`file=${escProp(e.file)}`, e.line ? `line=${e.line}` : "", `title=${escProp(`${f.ruleId} · ${f.rule.title}`)}`].filter(Boolean).join(",");
      out.push(`::${LEVEL[f.severity]} ${props}::${escData(`${f.message}${f.confidence === "likely" ? " (likely)" : ""}\nFix: ${f.rule.fix}`)}`);
      if (out.length >= max) return out;
    }
  }
  return out;
}

/** Prefix evidence paths so they're relative to the repository root, not the scanned subfolder. */
export function rebaseEvidence(reports: ScanReport[], prefix: string): ScanReport[] {
  if (!prefix || prefix === ".") return reports;
  const p = prefix.replace(/\/+$/, "");
  return reports.map((r) => {
    if (isBuiltFile(r)) return r;
    return {
      ...r,
      findings: r.findings.map((f) => ({ ...f, evidence: f.evidence.map((e) => (e.file ? { ...e, file: `${p}/${e.file}` } : e)) })),
    };
  });
}

export type Fetch = typeof fetch;

export type CommentTarget = {
  apiUrl: string; // e.g. https://api.github.com
  repo: string; // owner/name
  issueNumber: number;
  token: string;
  marker: string;
};

/**
 * Create the ShipCheck comment, or update it if one with the same marker exists.
 * Returns "created" | "updated"; throws on API errors (caller decides whether that's fatal).
 */
export async function upsertComment(target: CommentTarget, body: string, f: Fetch = fetch): Promise<"created" | "updated"> {
  const headers = {
    authorization: `Bearer ${target.token}`,
    accept: "application/vnd.github+json",
    "x-github-api-version": "2022-11-28",
    "content-type": "application/json",
    "user-agent": "shipcheck-action",
  };
  const base = `${target.apiUrl.replace(/\/$/, "")}/repos/${target.repo}/issues`;
  let existing: number | undefined;
  for (let page = 1; page <= 10 && existing === undefined; page++) {
    const res = await f(`${base}/${target.issueNumber}/comments?per_page=100&page=${page}`, { headers });
    if (!res.ok) throw new Error(`GitHub API ${res.status} listing comments: ${await res.text()}`);
    const list = (await res.json()) as { id: number; body?: string }[];
    existing = list.find((c) => c.body?.includes(target.marker))?.id;
    if (list.length < 100) break;
  }
  const payload = JSON.stringify({ body });
  if (existing !== undefined) {
    const res = await f(`${base}/comments/${existing}`, { method: "PATCH", headers, body: payload });
    if (!res.ok) throw new Error(`GitHub API ${res.status} updating comment: ${await res.text()}`);
    return "updated";
  }
  const res = await f(`${base}/${target.issueNumber}/comments`, { method: "POST", headers, body: payload });
  if (!res.ok) throw new Error(`GitHub API ${res.status} creating comment: ${await res.text()}`);
  return "created";
}

/** GitHub comments are capped at 65,536 characters. */
export function fitComment(body: string, limit = 65_000): string {
  if (body.length <= limit) return body;
  return body.slice(0, limit - 200) + "\n\n…report truncated. See the job summary or SARIF for all findings.";
}
