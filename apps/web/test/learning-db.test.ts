import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { anon, as, createUser, fixtureReports, freshDb, rejects, user, unlimited } from "./db";

/**
 * Phase 5: platform admins (Okayed staff), the review queue, rule specs,
 * "times seen" counts and accuracy tracking, all enforced in Postgres.
 */

let db: PGlite;
let alice: string, bob: string, staff: string;
let orgA: string, orgB: string;
let scanA: string; // iOS fail fixture: has IOS-* findings
let rejA: string; // org A's rejection linked to IOS-PERM-001

const q = <T = Record<string, unknown>>(uid: string, sql: string, params: unknown[] = []) =>
  as(db, user(uid), (tx) => tx.query<T>(sql, params)).then((r) => r.rows);
const one = async <T>(uid: string, sql: string, params: unknown[] = []) => (await q<{ r: T }>(uid, sql, params))[0]!.r;

const review = (uid: string, id: string, status: string, rules: string[] = [], spec: unknown = null) =>
  q(uid, "select public.admin_review_rejection($1, $2, 'Edited summary of the rejection', 'cause', 'trigger', 'fix', '{5.1.1}', $3, 'note', $4::jsonb) as r", [
    id,
    status,
    rules,
    spec === null ? null : JSON.stringify(spec),
  ]);
const addPublic = (uid: string, url: string, rules: string[] = []) =>
  one<string>(
    uid,
    "select public.admin_add_public_rejection($1, 'ios', '{5.1.1}', '{}', 'A developer was rejected for a vague camera prompt.', 'Vague purpose string', 'Camera prompt', 'Explain the feature', $2) as r",
    [url, rules],
  );
const report = (uid: string, scan: string, outcome: string, rejection: string | null = null, flagged: boolean | null = null) =>
  one<{ outcome: string; flagged: boolean; basis: string }>(uid, "select public.report_scan_outcome($1, $2, $3, $4) as r", [scan, outcome, rejection, flagged]);

beforeAll(async () => {
  db = await freshDb();
  alice = await createUser(db, "alice@a.test");
  bob = await createUser(db, "bob@b.test");
  staff = await createUser(db, "staff@shipcheck.test");
  // Staff are added by the database owner only (there's no API for it).
  await db.query("insert into private.platform_admins (user_id, note) values ($1, 'rules team')", [staff]);
  orgA = await one<string>(alice, "select public.create_organization('Org A', 'org-a') as r");
  orgB = await one<string>(bob, "select public.create_organization('Org B', 'org-b') as r");
  await unlimited(db, orgA);
  await unlimited(db, orgB);

  const token = "sc_test_learning_token_a";
  await db.query("insert into public.api_tokens (org_id, name, token_hash, token_prefix) values ($1, 'ci', encode(sha256(convert_to($2, 'UTF8')), 'hex'), 'sc_test')", [orgA, token]);
  const r = await as(db, anon, (tx) =>
    tx.query<{ r: { scanId: string } }>("select public.ingest_scan_with_token($1, $2::jsonb, 'cli', '{}'::jsonb) as r", [token, JSON.stringify(fixtureReports()[0])]),
  );
  scanA = r.rows[0]!.r.scanId;
  rejA = (
    await q<{ id: string }>(
      alice,
      "insert into public.rejections (org_id, platform, guidelines, summary, linked_rule_ids, created_by) values ($1, 'ios', '{5.1.1}', 'Camera purpose string missing', '{IOS-PERM-001}', $2) returning id",
      [orgA, alice],
    )
  )[0]!.id;
});

describe("platform admins", () => {
  it("only staff are platform admins; org owners are not", async () => {
    expect(await one(staff, "select public.is_platform_admin() as r")).toBe(true);
    expect(await one(alice, "select public.is_platform_admin() as r")).toBe(false);
    await rejects(as(db, anon, (tx) => tx.query("select public.is_platform_admin()")));
  });

  it("nobody can make themselves an admin through the API", async () => {
    expect(await rejects(q(alice, "insert into private.platform_admins (user_id) values ($1)", [alice]))).toMatch(/permission denied/);
    expect(await rejects(q(alice, "select * from private.platform_admins"))).toMatch(/permission denied/);
    expect(await one(alice, "select public.is_platform_admin() as r")).toBe(false);
  });

  it("staff read every org's rejections; members still see only their own", async () => {
    await q(bob, "insert into public.rejections (org_id, platform, summary, created_by) values ($1, 'android', 'Background location without declaration', $2)", [orgB, bob]);
    expect(await q(staff, "select id from public.rejections")).toHaveLength(2);
    expect(await q(alice, "select id from public.rejections")).toHaveLength(1);
    expect(await q(bob, "select id from public.rejections")).toHaveLength(1);
  });

  it("members can't call admin functions or read rule specs", async () => {
    expect(await rejects(review(alice, rejA, "approved", ["IOS-PERM-001"]))).toMatch(/Only Okayed staff/);
    expect(await rejects(addPublic(alice, "https://example.com/story"))).toMatch(/Only Okayed staff/);
    expect(await q(alice, "select * from public.rule_specs")).toHaveLength(0);
    // ...and can't write the review columns directly either.
    await rejects(q(alice, "update public.rejections set status = 'approved', reviewed_by = $1", [alice]));
    await rejects(q(alice, "update public.rejections set summary = 'x'"));
    await rejects(q(alice, "insert into public.rule_specs (platform, title, detection) values ('ios', 'x title', 'detect something')"));
  });

  it("members can't create public (org-less) rejections", async () => {
    await rejects(q(alice, "insert into public.rejections (org_id, platform, summary, created_by) values (null, 'ios', 'Fake public story', $1)", [alice]));
    await rejects(
      q(alice, "insert into public.rejections (org_id, platform, summary, created_by, source, source_url) values (null, 'ios', 'x', $1, 'public', 'https://a.example')", [alice]),
    );
  });
});

describe("review queue", () => {
  it("staff edit and approve a draft that an existing rule covers", async () => {
    const r = (await review(staff, rejA, "approved", ["IOS-PERM-001", "IOS-PERM-002"]))[0]!.r as { status: string; specId: string | null };
    expect(r).toMatchObject({ status: "approved", specId: null });
    const row = (await q<{ status: string; summary: string; linked_rule_ids: string[]; reviewed_by: string }>(staff, "select status, summary, linked_rule_ids, reviewed_by from public.rejections where id = $1", [rejA]))[0]!;
    expect(row).toMatchObject({ status: "approved", summary: "Edited summary of the rejection", linked_rule_ids: ["IOS-PERM-001", "IOS-PERM-002"], reviewed_by: staff });
    // The org still sees its (now reviewed) rejection.
    expect(await q(alice, "select id from public.rejections where id = $1", [rejA])).toHaveLength(1);
  });

  it("approving with no linked rule needs a rule spec, which is stored", async () => {
    const id = await addPublic(staff, "https://developer.apple.com/forums/thread/1");
    expect(await rejects(review(staff, id, "approved", []))).toMatch(/needs a rule spec/);
    const spec = { proposedRuleId: "IOS-PERM-009", platform: "ios", title: "Purpose string names no feature", severity: "warning", detection: "Purpose strings under 20 characters or with only generic words." };
    const r = (await review(staff, id, "approved", [], spec))[0]!.r as { specId: string };
    expect(r.specId).toMatch(/^[0-9a-f-]{36}$/);
    const specs = await q<{ proposed_rule_id: string; from_rejection_id: string; source_url: string; status: string }>(staff, "select proposed_rule_id, from_rejection_id, source_url, status from public.rule_specs");
    expect(specs).toEqual([{ proposed_rule_id: "IOS-PERM-009", from_rejection_id: id, source_url: "https://developer.apple.com/forums/thread/1", status: "spec" }]);
    // Proposed IDs are unique.
    const other = await addPublic(staff, "https://developer.apple.com/forums/thread/2");
    expect(await rejects(review(staff, other, "approved", [], spec))).toMatch(/duplicate|unique/i);
  });

  it("staff can reject a draft; bad statuses and rule ids are refused", async () => {
    const id = await addPublic(staff, "https://example.com/not-a-rejection", ["IOS-PRIV-001"]);
    await review(staff, id, "rejected", ["IOS-PRIV-001"]);
    expect(await rejects(review(staff, id, "published"))).toMatch(/Status must be/);
    expect(await rejects(review(staff, id, "draft", ["drop table"]))).toMatch(/Linked rule ids/);
  });

  it("public stories keep their link, have no org, and can't be imported twice", async () => {
    const rows = await q<{ org_id: string | null; source: string }>(staff, "select org_id, source from public.rejections where source = 'public'");
    expect(rows.every((r) => r.org_id === null)).toBe(true);
    expect(await rejects(addPublic(staff, "https://developer.apple.com/forums/thread/1"))).toMatch(/already in the queue/);
    // Only https links.
    await rejects(addPublic(staff, "http://example.com/story"));
    // Members never see public stories.
    expect(await q(alice, "select id from public.rejections where source = 'public'")).toHaveLength(0);
  });
});

describe("times seen", () => {
  it("counts links from drafts and approved rejections, not rejected drafts", async () => {
    const counts = await q<{ rule_id: string; times_seen: string }>(alice, "select * from public.rule_seen_counts()");
    const m = Object.fromEntries(counts.map((c) => [c.rule_id, Number(c.times_seen)]));
    expect(m["IOS-PERM-001"]).toBe(1);
    expect(m["IOS-PERM-002"]).toBe(1);
    expect(m["IOS-PRIV-001"]).toBeUndefined(); // only linked from a rejected draft
    // Only counts: no rows, org ids or summaries.
    expect(Object.keys(counts[0]!).sort()).toEqual(["last_seen", "rule_id", "times_seen"]);
  });

  it("is readable signed out (counts only) and grows with each new link", async () => {
    await addPublic(staff, "https://github.com/fastlane/fastlane/issues/1", ["IOS-PERM-001"]);
    const rows = await as(db, anon, (tx) => tx.query<{ times_seen: string }>("select times_seen from public.rule_seen_counts() where rule_id = 'IOS-PERM-001'"));
    expect(Number(rows.rows[0]!.times_seen)).toBe(2);
  });
});

describe("accuracy tracking", () => {
  it("a rejection linked to rules is judged in code against the scan's findings", async () => {
    const rules = (await q<{ rule_id: string }>(alice, "select distinct rule_id from public.findings where scan_id = $1", [scanA])).map((r) => r.rule_id);
    expect(rules.length).toBeGreaterThan(0);
    const hit = await q<{ id: string }>(alice, "insert into public.rejections (org_id, platform, summary, linked_rule_ids, created_by) values ($1, 'ios', 'Hit', $2, $3) returning id", [orgA, [rules[0]], alice]);
    // The user's own claim is ignored when the rules can decide.
    expect(await report(alice, scanA, "rejected", hit[0]!.id, false)).toEqual({ outcome: "rejected", flagged: true, basis: "linked_rules" });
    const miss = await q<{ id: string }>(alice, "insert into public.rejections (org_id, platform, summary, linked_rule_ids, created_by) values ($1, 'ios', 'Miss', '{AND-FGS-001}', $2) returning id", [orgA, alice]);
    expect(await report(alice, scanA, "rejected", miss[0]!.id, true)).toEqual({ outcome: "rejected", flagged: false, basis: "linked_rules" });
    // One outcome per scan: reporting again replaced it.
    expect(await q(alice, "select id from public.scan_outcomes")).toHaveLength(1);
  });

  it("without linked rules the user's answer is recorded; approvals record blockers", async () => {
    expect(await report(alice, scanA, "rejected", null, true)).toMatchObject({ flagged: true, basis: "reported" });
    expect(await rejects(report(alice, scanA, "rejected"))).toMatch(/flagged the reason/);
    const approved = await report(alice, scanA, "approved");
    expect(approved).toMatchObject({ outcome: "approved", basis: "blockers" });
    expect(await rejects(report(alice, scanA, "approved", rejA))).toMatch(/no rejection/);
  });

  it("other orgs can't report on, read, or link into a scan", async () => {
    expect(await rejects(report(bob, scanA, "approved"))).toMatch(/Scan not found/);
    expect(await q(bob, "select * from public.scan_outcomes")).toHaveLength(0);
    const bobRej = await q<{ id: string }>(bob, "select id from public.rejections");
    expect(await rejects(report(alice, scanA, "rejected", bobRej[0]!.id))).toMatch(/another organization/);
    await rejects(q(alice, "insert into public.scan_outcomes (org_id, scan_id, outcome, flagged, flag_basis) values ($1, $2, 'rejected', true, 'reported')", [orgA, scanA]));
    await rejects(q(alice, "update public.scan_outcomes set flagged = true"));
  });

  it("accuracy_stats gives the public 'caught X of last Y' numbers, aggregates only", async () => {
    // Fresh scans so each outcome is its own row.
    const token = "sc_test_learning_token_a";
    const scans: string[] = [];
    for (let i = 0; i < 3; i++) {
      const r = await as(db, anon, (tx) =>
        tx.query<{ r: { scanId: string } }>("select public.ingest_scan_with_token($1, $2::jsonb, 'cli', '{}'::jsonb) as r", [token, JSON.stringify(fixtureReports()[0])]),
      );
      scans.push(r.rows[0]!.r.scanId);
    }
    await report(alice, scans[0]!, "rejected", null, true);
    await report(alice, scans[1]!, "rejected", null, false);
    await report(alice, scans[2]!, "rejected", null, true);
    const stats = (await as(db, anon, (tx) => tx.query<{ r: Record<string, number> }>("select public.accuracy_stats(50) as r"))).rows[0]!.r;
    // scanA is now an approval (with blockers); the three new scans are rejections, two caught.
    expect(stats).toEqual({ caught: 2, rejections: 3, approvals: 1, approvedWithBlockers: 1 });
    const last2 = (await as(db, anon, (tx) => tx.query<{ r: Record<string, number> }>("select public.accuracy_stats(2) as r"))).rows[0]!.r;
    expect(last2.rejections).toBe(2);
    // Signed-out visitors can't read the outcome rows themselves.
    expect(await rejects(as(db, anon, (tx) => tx.query("select * from public.scan_outcomes")))).toMatch(/permission denied/);
  });
});
