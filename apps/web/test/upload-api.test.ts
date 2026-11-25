import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { toUploadPayload } from "@okayed/core";
import { as, createUser, fixtureReports, freshDb, pgliteRpc, user, unlimited } from "./db";
import { handleScanUpload, MAX_UPLOAD_BYTES, type Rpc } from "../lib/upload-api";
import { generateToken } from "../lib/tokens";

/** POST /api/v1/scans, run against the real migration in PGlite. */

let db: PGlite;
let rpc: Rpc;
let token: string;
let orgId: string;
let owner: string;

const post = (body: unknown, headers: Record<string, string> = {}) =>
  handleScanUpload(
    new Request("http://localhost/api/v1/scans", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}`, ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
    rpc,
    { appUrl: "http://localhost:3010" },
  );

beforeAll(async () => {
  db = await freshDb();
  rpc = pgliteRpc(db);
  owner = await createUser(db, "owner@a.test");
  orgId = (await as(db, user(owner), (tx) => tx.query<{ id: string }>("select public.create_organization('A', 'org-a') as id"))).rows[0]!.id;
  await unlimited(db, orgId);
  const t = generateToken();
  token = t.token;
  await as(db, user(owner), (tx) =>
    tx.query("insert into public.api_tokens (org_id, name, token_hash, token_prefix) values ($1, 'ci', $2, $3)", [orgId, t.hash, t.prefix]),
  );
});

describe("POST /api/v1/scans", () => {
  it("stores every report from a CLI upload and returns dashboard links", async () => {
    const payload = toUploadPayload(fixtureReports(), { source: "cli", commitSha: "abc1234", branch: "main", repo: "acme/app" });
    const res = await post(payload);
    expect(res.status).toBe(201);
    const body = (await res.json()) as { scans: { scanId: string; url: string }[] };
    expect(body.scans).toHaveLength(fixtureReports().length);
    expect(body.scans[0]!.url).toBe(`http://localhost:3010/scans/${body.scans[0]!.scanId}`);

    const rows = await as(db, user(owner), (tx) =>
      tx.query<{ source: string; commit_sha: string; branch: string; repo: string; root: string }>(
        "select source, commit_sha, branch, repo, report->'facts'->>'root' as root from public.scans",
      ),
    );
    expect(rows.rows).toHaveLength(fixtureReports().length);
    for (const r of rows.rows) {
      expect(r).toMatchObject({ source: "cli", commit_sha: "abc1234", branch: "main", repo: "acme/app" });
      expect(r.root).toBeNull();
    }
    const apps = await as(db, user(owner), (tx) => tx.query<{ platform: string }>("select platform::text as platform from public.apps order by 1"));
    expect(apps.rows.map((a) => a.platform)).toEqual(["android", "ios"]);
  });

  it("toUploadPayload never sends the absolute path of the scanned folder", () => {
    const payload = toUploadPayload(fixtureReports(), { source: "cli" });
    for (const r of payload.reports) expect(r.facts.root).not.toContain("/");
  });

  it("accepts a single `report` from the GitHub Action", async () => {
    const res = await post({ report: fixtureReports()[0], meta: { source: "action", prNumber: 7 } });
    expect(res.status).toBe(201);
    const r = await as(db, user(owner), (tx) => tx.query<{ pr_number: number }>("select pr_number from public.scans where source = 'action'"));
    expect(r.rows[0]!.pr_number).toBe(7);
  });

  it("401 without a token, with a malformed token, or with an unknown token", async () => {
    expect((await post({ report: fixtureReports()[0] }, { authorization: "" })).status).toBe(401);
    expect((await post({ report: fixtureReports()[0] }, { authorization: "Bearer nope" })).status).toBe(401);
    expect((await post({ report: fixtureReports()[0] }, { authorization: `Bearer ${generateToken().token}` })).status).toBe(401);
  });

  it("401 once the token is revoked", async () => {
    const t = generateToken();
    await as(db, user(owner), (tx) =>
      tx.query("insert into public.api_tokens (org_id, name, token_hash, token_prefix, revoked_at) values ($1, 'old', $2, $3, now())", [orgId, t.hash, t.prefix]),
    );
    expect((await post({ report: fixtureReports()[0] }, { authorization: `Bearer ${t.token}` })).status).toBe(401);
  });

  it("400 for bodies that are not Okayed reports", async () => {
    expect((await post("{not json")).status).toBe(400);
    expect((await post({})).status).toBe(400);
    expect((await post({ reports: [] })).status).toBe(400);
    const bad = fixtureReports()[0]!;
    (bad.summary as { verdict: string }).verdict = "PURPLE";
    const res = await post({ report: bad });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toMatch(/verdict/);
    const evil = fixtureReports()[0]!;
    evil.findings[0]!.rule.sourceUrl = "javascript:alert(1)";
    expect((await post({ report: evil })).status).toBe(400);
    expect((await post({ report: fixtureReports()[0], meta: { source: "web" } })).status).toBe(400);
  });

  it("415 for non-JSON and 413 for oversized bodies", async () => {
    expect((await post({ report: fixtureReports()[0] }, { "content-type": "text/plain" })).status).toBe(415);
    expect((await post({ report: fixtureReports()[0] }, { "content-length": String(MAX_UPLOAD_BYTES + 1) })).status).toBe(413);
  });

  it("does not leak database errors", async () => {
    const failing: Rpc = async () => ({ data: null, error: { code: "XX000", message: "internal detail: table x" } });
    const res = await handleScanUpload(
      new Request("http://localhost/api/v1/scans", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({ report: fixtureReports()[0] }),
      }),
      failing,
    );
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain("internal detail");
  });
});
