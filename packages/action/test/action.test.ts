import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ACTION = join(__dirname, "..", "dist", "index.js");
const REPO_ROOT = join(__dirname, "..", "..", "..");

type Req = { method: string; url: string; body: string; auth?: string };
let server: Server;
let port = 0;
let requests: Req[] = [];
let comments: { id: number; body: string }[] = [];
let forbid = false;
let uploads: { auth?: string; body: any }[] = [];

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      requests.push({ method: req.method!, url: req.url!, body, auth: req.headers.authorization });
      res.setHeader("content-type", "application/json");
      if (req.url === "/api/v1/scans") {
        uploads.push({ auth: req.headers.authorization, body: JSON.parse(body) });
        return res.writeHead(201).end(JSON.stringify({ scans: [{ scanId: "s1", appId: "a1", url: "https://dash.test/scans/s1" }] }));
      }
      if (forbid) return res.writeHead(403).end(JSON.stringify({ message: "Resource not accessible by integration" }));
      if (req.method === "GET") return res.end(JSON.stringify(comments));
      if (req.method === "POST") {
        const c = { id: comments.length + 100, body: JSON.parse(body).body };
        comments.push(c);
        return res.writeHead(201).end(JSON.stringify(c));
      }
      if (req.method === "PATCH") {
        const id = Number(req.url!.split("/").pop());
        const c = comments.find((x) => x.id === id)!;
        c.body = JSON.parse(body).body;
        return res.end(JSON.stringify(c));
      }
      res.writeHead(404).end("{}");
    });
  });
  await new Promise<void>((r) => server.listen(0, () => r()));
  port = (server.address() as { port: number }).port;
});
afterAll(() => server.close());

function runAction(inputs: Record<string, string>, event: object = { pull_request: { number: 7 } }) {
  const dir = mkdtempSync(join(tmpdir(), "sc-action-"));
  const files = { out: join(dir, "out"), summary: join(dir, "summary"), event: join(dir, "event.json") };
  writeFileSync(files.out, "");
  writeFileSync(files.summary, "");
  writeFileSync(files.event, JSON.stringify(event));
  return new Promise<{ code: number; stdout: string; outputs: Record<string, string>; summary: string }>((resolve) => {
    const child = spawn("node", [ACTION], {
      env: {
        PATH: process.env.PATH,
        GITHUB_WORKSPACE: REPO_ROOT,
        GITHUB_OUTPUT: files.out,
        GITHUB_STEP_SUMMARY: files.summary,
        GITHUB_EVENT_PATH: files.event,
        GITHUB_API_URL: `http://127.0.0.1:${port}`,
        GITHUB_REPOSITORY: "acme/app",
        RUNNER_TEMP: dir,
        SC_TOKEN: "test-token",
        SC_FAIL_ON: "blocker",
        SC_COMMENT: "true",
        SC_ANNOTATIONS: "true",
        ...inputs,
      },
    });
    let stdout = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stdout += d));
    child.on("close", (code) => {
      const outputs = Object.fromEntries(readFileSync(files.out, "utf8").trim().split("\n").filter(Boolean).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
      resolve({ code: code ?? 0, stdout, outputs, summary: readFileSync(files.summary, "utf8") });
    });
  });
}

describe("GitHub Action", () => {
  it("scans, writes outputs, annotates with repo-relative paths and creates one PR comment", async () => {
    requests = []; comments = []; forbid = false;
    const r = await runAction({ SC_PATH: "fixtures/ios-fail" });
    expect(r.code).toBe(0); // the composite's last step does the failing, after SARIF upload
    expect(r.outputs).toMatchObject({ verdict: "RED", failed: "true", category: "fixtures_ios-fail" });
    expect(Number(r.outputs.blockers)).toBeGreaterThan(0);
    expect(JSON.parse(readFileSync(r.outputs["sarif-file"]!, "utf8")).runs[0].results[0].locations[0].physicalLocation.artifactLocation.uri).toMatch(/^fixtures\/ios-fail\//);
    expect(r.stdout).toContain("::error file=fixtures/ios-fail/Demo/Scanner.swift,line=9,title=IOS-PERM-001");
    expect(r.summary).toContain("Ship Score");
    expect(requests.map((q) => q.method)).toEqual(["GET", "POST"]);
    expect(requests[0]!.auth).toBe("Bearer test-token");
    expect(comments[0]!.body).toContain("<!-- shipcheck-report:fixtures/ios-fail -->");
  });

  it("updates the same comment on the next push instead of adding another", async () => {
    requests = [];
    await runAction({ SC_PATH: "fixtures/ios-fail" });
    expect(requests.map((q) => q.method)).toEqual(["GET", "PATCH"]);
    expect(comments).toHaveLength(1);
  });

  it("keeps a separate comment per scanned path (iOS and Android jobs)", async () => {
    requests = [];
    const r = await runAction({ SC_PATH: "fixtures/android-pass" });
    expect(r.outputs).toMatchObject({ verdict: "GREEN", failed: "false", blockers: "0" });
    expect(comments).toHaveLength(2);
  });

  it("does not fail the check when the token can't comment (fork PRs)", async () => {
    forbid = true;
    const r = await runAction({ SC_PATH: "fixtures/android-pass" });
    forbid = false;
    expect(r.code).toBe(0);
    expect(r.stdout).toContain("::warning title=ShipCheck::Could not post the PR comment");
  });

  it("skips the comment outside pull requests and honours fail-on never", async () => {
    requests = [];
    const r = await runAction({ SC_PATH: "fixtures/ios-fail", SC_FAIL_ON: "never" }, { ref: "refs/heads/main" });
    expect(requests).toHaveLength(0);
    expect(r.outputs.failed).toBe("false");
    expect(r.stdout).toContain("Not a pull request event");
  });

  it("reports a clear error for a bad path", async () => {
    const r = await runAction({ SC_PATH: "nope" });
    expect(r.code).toBe(1);
    expect(r.stdout).toContain("::error title=ShipCheck::Path not found");
  });

  it("uploads results to the dashboard only when upload is on, and links the scan in the PR comment", async () => {
    requests = []; comments = []; uploads = []; forbid = false;
    await runAction({ SC_PATH: "fixtures/ios-fail" });
    expect(uploads).toHaveLength(0);

    const token = "sc_" + "b".repeat(43);
    const r = await runAction(
      { SC_PATH: "fixtures/ios-fail", SC_UPLOAD: "true", SC_API_TOKEN: token, SC_API_URL: `http://127.0.0.1:${port}`, GITHUB_HEAD_REF: "feature/x" },
      { pull_request: { number: 9, head: { sha: "0123456789abcdef0123456789abcdef01234567" } } },
    );
    expect(r.stdout).toContain(`::add-mask::${token}`);
    expect(uploads).toHaveLength(1);
    expect(uploads[0]!.auth).toBe(`Bearer ${token}`);
    expect(uploads[0]!.body.meta).toMatchObject({ source: "action", prNumber: 9, branch: "feature/x", repo: "acme/app", commitSha: "0123456789abcdef0123456789abcdef01234567" });
    expect(uploads[0]!.body.reports[0].findings[0].evidence[0].file).toMatch(/^fixtures\/ios-fail\//);
    expect(comments.at(-1)!.body).toContain("[view this scan](https://dash.test/scans/s1)");
  });

  it("a failed upload warns but never fails the check", async () => {
    const r = await runAction({ SC_PATH: "fixtures/android-pass", SC_UPLOAD: "true", SC_API_TOKEN: "x", SC_API_URL: "http://127.0.0.1:1" });
    expect(r.code).toBe(0);
    expect(r.outputs.failed).toBe("false");
    expect(r.stdout).toContain("Dashboard upload failed");
  });

  it("scans a macOS project: inline annotations, Mac App Store heading, and outside-the-store mode", async () => {
    forbid = false;
    const r = await runAction({ SC_PATH: "fixtures/macos-fail" });
    expect(r.outputs).toMatchObject({ verdict: "RED", failed: "true" });
    expect(r.stdout).toMatch(/::error file=fixtures\/macos-fail\/Tracker\/TrackerApp\.swift,line=\d+,title=MAC-SELF-001/);
    const comment = comments.find((c) => c.body.includes("shipcheck-report:fixtures/macos-fail -->"))!;
    expect(comment.body).toContain("macOS · Mac App Store");
    expect(comment.body).toContain("MAC-UPD-001");
    const direct = await runAction({ SC_PATH: "fixtures/macos-fail", SC_DISTRIBUTION: "direct" }, { ref: "refs/heads/main" });
    expect(direct.summary).toContain("outside the Mac App Store");
    expect(direct.summary).toContain("MAC-DIST-001");
    expect(direct.summary).not.toContain("MAC-UPD-001");
  });
});
