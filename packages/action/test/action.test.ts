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

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      requests.push({ method: req.method!, url: req.url!, body, auth: req.headers.authorization });
      res.setHeader("content-type", "application/json");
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
});
