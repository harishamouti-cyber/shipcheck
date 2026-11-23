import { describe, expect, it } from "vitest";
import { parseInput, runRules } from "@okayed/core";
import { join } from "node:path";
import { handleWebReport, type IngestRpc } from "../lib/web-report-upload";

/** Results of an in-browser scan: validated like any upload, saved through ingest_web_scan. */
const report = runRules(parseInput(join(__dirname, "..", "..", "..", "fixtures", "ios-fail"))[0]!);
const req = (body: unknown, type = "application/json") =>
  new Request("http://x/api/scans/report?org=o", { method: "POST", headers: { "content-type": type }, body: typeof body === "string" ? body : JSON.stringify(body) });
const org = { id: "00000000-0000-0000-0000-000000000001", slug: "acme" };

describe("browser scan results upload", () => {
  it("saves each validated report and returns the scan page link", async () => {
    const calls: unknown[] = [];
    const ingest: IngestRpc = async (args) => (calls.push(args), { data: { scanId: "s1", appId: "a1" }, error: null });
    const res = await handleWebReport(req({ reports: [report] }), org, ingest);
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ scans: [{ scanId: "s1", appId: "a1", url: "/dashboard/acme/scans/s1" }] });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ p_org: org.id, p_meta: { scannedIn: "browser" } });
  });

  it("refuses malformed or oversized results and unknown orgs", async () => {
    const never: IngestRpc = async () => { throw new Error("must not be called"); };
    expect((await handleWebReport(req({ reports: [{ facts: {} }] }), org, never)).status).toBe(400);
    expect((await handleWebReport(req({ reports: [] }), org, never)).status).toBe(400);
    expect((await handleWebReport(req("{", "application/json"), org, never)).status).toBe(400);
    expect((await handleWebReport(req({ reports: [report] }, "text/plain"), org, never)).status).toBe(415);
    expect((await handleWebReport(req("x".repeat(4 * 1024 * 1024 + 1)), org, never)).status).toBe(413);
    expect((await handleWebReport(req({ reports: [report] }), null, never)).status).toBe(404);
  });
});
