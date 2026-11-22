import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import { spawn } from "node:child_process";
import { join } from "node:path";

const CLI = join(__dirname, "..", "dist", "index.js");
const FIX = join(__dirname, "..", "..", "..", "fixtures");
const TOKEN = "sc_" + "a".repeat(43);

let server: Server;
let base = "";
let received: { auth?: string; body: any }[] = [];
let status = 201;

const run = (args: string[], env: Record<string, string> = {}) =>
  new Promise<{ code: number | null; stderr: string; stdout: string }>((resolve) => {
    const p = spawn("node", [CLI, ...args], { env: { ...process.env, SHIPCHECK_TOKEN: "", SHIPCHECK_API_URL: "", ...env } });
    let stderr = "", stdout = "";
    p.stderr.on("data", (d) => (stderr += d));
    p.stdout.on("data", (d) => (stdout += d));
    p.on("close", (code) => resolve({ code, stderr, stdout }));
  });

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      received.push({ auth: req.headers.authorization, body: JSON.parse(body) });
      res.writeHead(status, { "content-type": "application/json" });
      res.end(status === 201 ? JSON.stringify({ scans: [{ scanId: "s1", appId: "a1", url: `${base}/scans/s1` }] }) : JSON.stringify({ error: "Invalid or revoked API token" }));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(() => server.close());

describe("shipcheck --upload", () => {
  it("uploads nothing without --upload", async () => {
    received = [];
    await run([join(FIX, "ios-fail")], { SHIPCHECK_TOKEN: TOKEN, SHIPCHECK_API_URL: base });
    expect(received).toHaveLength(0);
  });

  it("posts results with the token and keeps the scan's exit code", async () => {
    received = [];
    status = 201;
    const r = await run([join(FIX, "ios-fail"), "--upload"], { SHIPCHECK_TOKEN: TOKEN, SHIPCHECK_API_URL: base });
    expect(r.code).toBe(1); // blockers still fail the run
    expect(r.stderr).toContain(`uploaded → ${base}/scans/s1`);
    expect(received).toHaveLength(1);
    expect(received[0]!.auth).toBe(`Bearer ${TOKEN}`);
    const payload = received[0]!.body;
    expect(payload.meta.source).toBe("cli");
    expect(payload.reports[0].findings.length).toBeGreaterThan(0);
    // Only results leave the machine: no absolute paths.
    expect(payload.reports[0].facts.root).toBe("ios-fail");
    expect(JSON.stringify(payload)).not.toContain(FIX);
  });

  it("explains what is missing", async () => {
    expect((await run([join(FIX, "ios-pass"), "--upload"], { SHIPCHECK_API_URL: base })).stderr).toContain("SHIPCHECK_TOKEN");
    expect((await run([join(FIX, "ios-pass"), "--upload"], { SHIPCHECK_TOKEN: TOKEN })).stderr).toContain("SHIPCHECK_API_URL");
    const insecure = await run([join(FIX, "ios-pass"), "--upload", "--api-url", "http://example.com"], { SHIPCHECK_TOKEN: TOKEN });
    expect(insecure.code).toBe(2);
    expect(insecure.stderr).toContain("https://");
  });

  it("reports a rejected token and exits 2", async () => {
    status = 401;
    const r = await run([join(FIX, "ios-pass"), "--upload"], { SHIPCHECK_TOKEN: TOKEN, SHIPCHECK_API_URL: base });
    expect(r.code).toBe(2);
    expect(r.stderr).toContain("Invalid or revoked API token");
    status = 201;
  });
});
