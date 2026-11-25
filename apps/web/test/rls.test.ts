import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { anon, as, createUser, fixtureReports, freshDb, rejects, user, unlimited } from "./db";
import { generateToken, hashToken } from "../lib/tokens";

/**
 * Row Level Security: a user only ever sees their own organization's data,
 * and roles (owner/admin/member) limit what they can change.
 */

let db: PGlite;
let alice: string, bob: string, carol: string, dave: string;
let orgA: string, orgB: string;
let tokenA: string;

async function createOrg(uid: string, name: string, slug: string) {
  const r = await as(db, user(uid), (tx) => tx.query<{ id: string }>("select public.create_organization($1, $2) as id", [name, slug]));
  await unlimited(db, r.rows[0]!.id);
  return r.rows[0]!.id;
}

async function ingestWithToken(token: string, reportIndex = 0) {
  const report = fixtureReports()[reportIndex]!;
  return as(db, anon, (tx) =>
    tx.query<{ r: { scanId: string; appId: string; orgId: string } }>(
      "select public.ingest_scan_with_token($1, $2::jsonb, 'cli', '{}'::jsonb) as r",
      [token, JSON.stringify(report)],
    ),
  ).then((x) => x.rows[0]!.r);
}

const count = async (uid: string | null, table: string) =>
  (await as(db, uid ? user(uid) : anon, (tx) => tx.query<{ n: number }>(`select count(*)::int as n from public.${table}`))).rows[0]!.n;

beforeAll(async () => {
  db = await freshDb();
  alice = await createUser(db, "alice@a.test"); // owner of A
  bob = await createUser(db, "bob@b.test"); // owner of B
  carol = await createUser(db, "carol@a.test"); // member of A
  dave = await createUser(db, "dave@a.test"); // admin of A

  orgA = await createOrg(alice, "Agency A", "agency-a");
  orgB = await createOrg(bob, "Studio B", "studio-b");
  await as(db, user(alice), (tx) => tx.query("select public.add_member($1, 'carol@a.test', 'member')", [orgA]));
  await as(db, user(alice), (tx) => tx.query("select public.add_member($1, 'dave@a.test', 'admin')", [orgA]));

  const t = generateToken();
  tokenA = t.token;
  await as(db, user(alice), (tx) =>
    tx.query("insert into public.api_tokens (org_id, name, token_hash, token_prefix) values ($1, 'ci', $2, $3)", [orgA, t.hash, t.prefix]),
  );
  await ingestWithToken(tokenA, 0);

  const tb = generateToken();
  await as(db, user(bob), (tx) =>
    tx.query("insert into public.api_tokens (org_id, name, token_hash, token_prefix) values ($1, 'ci', $2, $3)", [orgB, tb.hash, tb.prefix]),
  );
  await ingestWithToken(tb.token, 1);
});

describe("isolation between organizations", () => {
  it("every table has RLS enabled", async () => {
    const r = await db.query<{ relname: string; relrowsecurity: boolean }>(
      "select c.relname, c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r'",
    );
    expect(r.rows.length).toBeGreaterThanOrEqual(6);
    for (const row of r.rows) expect(row.relrowsecurity, row.relname).toBe(true);
  });

  it("each owner sees only their own org, apps, scans and findings", async () => {
    for (const table of ["organizations", "apps", "scans"]) {
      expect(await count(alice, table), `alice ${table}`).toBe(1);
      expect(await count(bob, table), `bob ${table}`).toBe(1);
    }
    const aliceOrgs = await as(db, user(alice), (tx) => tx.query<{ slug: string }>("select slug from public.organizations"));
    expect(aliceOrgs.rows.map((r) => r.slug)).toEqual(["agency-a"]);
    const aliceFindings = await as(db, user(alice), (tx) => tx.query<{ org_id: string }>("select distinct org_id from public.findings"));
    expect(aliceFindings.rows).toEqual([{ org_id: orgA }]);
    const bobFindings = await as(db, user(bob), (tx) => tx.query<{ org_id: string }>("select distinct org_id from public.findings"));
    expect(bobFindings.rows).toEqual([{ org_id: orgB }]);
  });

  it("a user cannot read another org's rows even by id", async () => {
    const r = await as(db, user(bob), (tx) => tx.query("select * from public.scans where org_id = $1", [orgA]));
    expect(r.rows).toHaveLength(0);
    const m = await as(db, user(bob), (tx) => tx.query("select * from public.members where org_id = $1", [orgA]));
    expect(m.rows).toHaveLength(0);
  });

  it("a user cannot change or delete another org's data", async () => {
    await as(db, user(bob), (tx) => tx.query("update public.organizations set name = 'pwned' where id = $1", [orgA]));
    await as(db, user(bob), (tx) => tx.query("delete from public.apps where org_id = $1", [orgA]));
    await as(db, user(bob), (tx) => tx.query("delete from public.scans where org_id = $1", [orgA]));
    expect((await db.query<{ name: string }>("select name from public.organizations where id = $1", [orgA])).rows[0]!.name).toBe("Agency A");
    expect(await count(alice, "apps")).toBe(1);
    expect(await count(alice, "scans")).toBe(1);
  });

  it("a user cannot add themselves to another org or create apps in it", async () => {
    await rejects(as(db, user(bob), (tx) => tx.query("insert into public.members (org_id, user_id, role) values ($1, $2, 'owner')", [orgA, bob])));
    await rejects(as(db, user(bob), (tx) => tx.query("select public.add_member($1, 'bob@b.test', 'member')", [orgA])));
    await rejects(
      as(db, user(bob), (tx) => tx.query("insert into public.apps (org_id, platform, bundle_id, name) values ($1, 'ios', 'x.y', 'x')", [orgA])),
    );
  });

  it("signed-out visitors can read nothing", async () => {
    for (const table of ["organizations", "members", "apps", "scans", "findings", "api_tokens"]) {
      const msg = await rejects(as(db, anon, (tx) => tx.query(`select * from public.${table}`)));
      expect(msg).toMatch(/permission denied/);
    }
  });

  it("nobody can write scans or findings directly, only through ingest", async () => {
    const appId = (await as(db, user(alice), (tx) => tx.query<{ id: string }>("select id from public.apps"))).rows[0]!.id;
    await rejects(
      as(db, user(alice), (tx) =>
        tx.query("insert into public.scans (org_id, app_id, source, score, verdict, report) values ($1, $2, 'web', 100, 'GREEN', '{}')", [orgA, appId]),
      ),
    );
    await rejects(as(db, user(alice), (tx) => tx.query("update public.findings set severity = 'info'")));
  });
});

describe("roles inside an organization", () => {
  it("members can read the org's scans but not its API tokens", async () => {
    expect(await count(carol, "scans")).toBe(1);
    expect(await count(carol, "api_tokens")).toBe(0);
    expect(await count(dave, "api_tokens")).toBe(1);
    expect(await count(alice, "api_tokens")).toBe(1);
  });

  it("members cannot create tokens, delete apps, or add people", async () => {
    const t = generateToken();
    await rejects(
      as(db, user(carol), (tx) =>
        tx.query("insert into public.api_tokens (org_id, name, token_hash, token_prefix) values ($1, 'x', $2, $3)", [orgA, t.hash, t.prefix]),
      ),
    );
    await as(db, user(carol), (tx) => tx.query("delete from public.apps where org_id = $1", [orgA]));
    expect(await count(alice, "apps")).toBe(1);
    await rejects(as(db, user(carol), (tx) => tx.query("select public.add_member($1, 'bob@b.test')", [orgA])));
  });

  it("admins cannot promote anyone to owner or demote the owner", async () => {
    await rejects(as(db, user(dave), (tx) => tx.query("select public.add_member($1, 'bob@b.test', 'owner')", [orgA])));
    const msg = await rejects(
      as(db, user(dave), (tx) => tx.query("update public.members set role = 'owner' where org_id = $1 and user_id = $2", [orgA, carol])),
    );
    expect(msg).toMatch(/row-level security/);
    // The owner's row is invisible to an admin's update, so this changes nothing.
    await as(db, user(dave), (tx) => tx.query("update public.members set role = 'member' where org_id = $1 and user_id = $2", [orgA, alice]));
    const roles = await db.query<{ user_id: string; role: string }>("select user_id, role from public.members where org_id = $1", [orgA]);
    const byUser = Object.fromEntries(roles.rows.map((r) => [r.user_id, r.role]));
    expect(byUser[alice]).toBe("owner");
    expect(byUser[carol]).toBe("member");
  });

  it("the last owner cannot leave or be demoted", async () => {
    const msg = await rejects(as(db, user(alice), (tx) => tx.query("delete from public.members where org_id = $1 and user_id = $2", [orgA, alice])));
    expect(msg).toMatch(/at least one owner/);
    await rejects(as(db, user(alice), (tx) => tx.query("update public.members set role = 'admin' where org_id = $1 and user_id = $2", [orgA, alice])));
  });

  it("owners cannot change their plan directly", async () => {
    const msg = await rejects(as(db, user(alice), (tx) => tx.query("update public.organizations set plan = 'enterprise' where id = $1", [orgA])));
    expect(msg).toMatch(/permission denied/);
  });

  it("deleting an org removes everything in it", async () => {
    const zed = await createUser(db, "zed@z.test");
    const orgZ = await createOrg(zed, "Temp", "temp-org");
    const t = generateToken();
    await as(db, user(zed), (tx) =>
      tx.query("insert into public.api_tokens (org_id, name, token_hash, token_prefix) values ($1, 'x', $2, $3)", [orgZ, t.hash, t.prefix]),
    );
    await ingestWithToken(t.token, 0);
    await as(db, user(zed), (tx) => tx.query("delete from public.organizations where id = $1", [orgZ]));
    const left = await db.query<{ n: number }>("select count(*)::int as n from public.findings where org_id = $1", [orgZ]);
    expect(left.rows[0]!.n).toBe(0);
  });
});

describe("ingest functions", () => {
  it("hashes tokens the same way in Node and in Postgres", async () => {
    const r = await db.query<{ h: string }>("select encode(sha256(convert_to($1, 'UTF8')), 'hex') as h", [tokenA]);
    expect(r.rows[0]!.h).toBe(hashToken(tokenA));
  });

  it("a token upload lands in the token's org with findings and evidence", async () => {
    const res = await ingestWithToken(tokenA, 0);
    expect(res.orgId).toBe(orgA);
    const scan = await as(db, user(carol), (tx) =>
      tx.query<{ blocker_count: number; report: { facts: Record<string, unknown> }; source: string }>(
        "select blocker_count, report, source from public.scans where id = $1",
        [res.scanId],
      ),
    );
    expect(scan.rows[0]!.source).toBe("cli");
    expect(scan.rows[0]!.blocker_count).toBeGreaterThan(0);
    expect(scan.rows[0]!.report.facts.root).toBeUndefined();
    const f = await as(db, user(carol), (tx) =>
      tx.query<{ rule_id: string; file: string | null; line: number | null; source_url: string }>(
        "select rule_id, file, line, source_url from public.findings where scan_id = $1",
        [res.scanId],
      ),
    );
    const expected = fixtureReports()[0]!.findings.length;
    expect(f.rows).toHaveLength(expected);
    expect(f.rows.every((r) => r.source_url.startsWith("https://"))).toBe(true);
    expect(f.rows.some((r) => r.file && r.line)).toBe(true);
    // Same app reused on the second upload.
    expect(await count(alice, "apps")).toBe(1);
  });

  it("rejects wrong and revoked tokens", async () => {
    expect(await rejects(ingestWithToken(generateToken().token))).toMatch(/Invalid or revoked/);
    const t = generateToken();
    await as(db, user(dave), (tx) =>
      tx.query("insert into public.api_tokens (org_id, name, token_hash, token_prefix) values ($1, 'old', $2, $3)", [orgA, t.hash, t.prefix]),
    );
    await ingestWithToken(t.token);
    await as(db, user(dave), (tx) => tx.query("update public.api_tokens set revoked_at = now() where token_hash = $1", [t.hash]));
    expect(await rejects(ingestWithToken(t.token))).toMatch(/Invalid or revoked/);
  });

  it("web ingest only works for members of that org", async () => {
    const report = JSON.stringify(fixtureReports()[1]);
    await as(db, user(carol), (tx) => tx.query("select public.ingest_web_scan($1, $2::jsonb)", [orgA, report]));
    const msg = await rejects(as(db, user(bob), (tx) => tx.query("select public.ingest_web_scan($1, $2::jsonb)", [orgA, report])));
    expect(msg).toMatch(/not a member/);
    await rejects(as(db, anon, (tx) => tx.query("select public.ingest_web_scan($1, $2::jsonb)", [orgA, report])));
  });

  it("signed-out callers cannot create orgs or add members", async () => {
    await rejects(as(db, anon, (tx) => tx.query("select public.create_organization('x', 'x-org')")));
    await rejects(as(db, anon, (tx) => tx.query("select public.add_member($1, 'bob@b.test')", [orgA])));
  });
});

describe("member directory", () => {
  it("members see their org's emails; outsiders see none", async () => {
    const mine = await as(db, user(carol), (tx) => tx.query<{ email: string }>("select email from public.list_members($1)", [orgA]));
    expect(mine.rows.map((r) => r.email).sort()).toEqual(["alice@a.test", "carol@a.test", "dave@a.test"]);
    const theirs = await as(db, user(bob), (tx) => tx.query("select * from public.list_members($1)", [orgA]));
    expect(theirs.rows).toHaveLength(0);
    await rejects(as(db, anon, (tx) => tx.query("select * from public.list_members($1)", [orgA])));
  });
});
