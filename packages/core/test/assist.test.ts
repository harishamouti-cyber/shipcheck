import { describe, expect, it } from "vitest";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { acceptFindings, applyBaseline, deadlines, loadBaseline, parseInput, privacyDraft, reviewNotes, runRules, toMarkdown, toText, toUploadPayload } from "../src/index.js";

const FIX = join(__dirname, "..", "..", "..", "fixtures");
const NOW = new Date("2026-11-24T00:00:00Z");
const facts = (name: string) => parseInput(join(FIX, name))[0]!;
const copy = (name: string) => {
  const dir = mkdtempSync(join(tmpdir(), "okayed-assist-"));
  cpSync(join(FIX, name), dir, { recursive: true });
  return dir;
};

describe("okayed privacy", () => {
  it("separates what the build proves from what depends on the server, with a reason for each", () => {
    const d = privacyDraft(facts("ios-declared-fail"))!;
    expect(d.store).toBe("app_store");
    const crash = d.rows.find((r) => r.key === "CrashData")!;
    expect(crash).toMatchObject({ answer: "tick", category: "Diagnostics" });
    expect(crash.why.join()).toMatch(/FirebaseCrashlytics says so in its privacy manifest/);
    expect(d.markdown).toMatch(/## Tick these: the build shows them[\s\S]*Crash Data/);
    expect(d.markdown).toMatch(/Review every line/);
    expect(d.markdown).not.toMatch(/approved|guarantee/i);
  });
  it("drafts Google Play's form with Play's own wording", () => {
    const d = privacyDraft(facts("android-declared-fail"))!;
    expect(d.store).toBe("google_play");
    expect(d.rows.length).toBeGreaterThan(0);
    expect(d.markdown).toMatch(/Data safety \(Play Console\)/);
    expect(d.markdown).toMatch(/Export to CSV/);
  });
});

describe("okayed notes", () => {
  it("lists what reviewers ask about, with TODOs where only the developer knows, and never volunteers problems", () => {
    const n = reviewNotes(facts("ios-social-ai-fail"));
    const titles = n.sections.map((s) => s.title);
    expect(titles).toEqual(expect.arrayContaining(["Sign in", "AI and user data", "Account deletion"]));
    expect(n.markdown).toMatch(/The app sends data to OpenAI API/);
    expect(n.markdown).toMatch(/TODO: say where users give permission/);
    expect(n.markdown).not.toMatch(/Explain if asked|reject/i);
  });
  it("uses the demo account and deletion it finds", () => {
    const dir = copy("ios-social-ai-pass");
    const ri = join(dir, "fastlane", "metadata", "review_information");
    cpSync(join(FIX, "ios-social-ai-pass"), dir, { recursive: true });
    mkdirSync(ri, { recursive: true });
    writeFileSync(join(ri, "demo_user.txt"), "review@example-app.dev");
    writeFileSync(join(ri, "demo_password.txt"), "x");
    const n = reviewNotes(parseInput(dir)[0]!);
    expect(n.sections.find((s) => s.title === "Sign in")).toMatchObject({ todo: false });
    expect(n.sections.find((s) => s.title === "Account deletion")!.lines.join()).toMatch(/TODO: describe the steps[\s\S]*Found:/);
    rmSync(dir, { recursive: true, force: true });
  });
});

describe("okayed deadlines", () => {
  it("shows overdue and upcoming Play requirements for this app", () => {
    const list = deadlines(facts("android-fail"), { now: NOW });
    expect(list.find((d) => d.title.startsWith("Target Android"))).toMatchObject({ status: "overdue", date: "2026-08-31" });
    expect(list.map((d) => d.date)).toEqual([...list.map((d) => d.date)].sort());
  });
  it("says check, never overdue, when the build can't tell", () => {
    expect(deadlines(facts("ios-pass"), { now: NOW })[0]).toMatchObject({ status: "check" });
  });
});

describe("baseline", () => {
  it("accepted findings aren't scored and don't block, but stay visible everywhere", () => {
    const dir = copy("ios-fail");
    const report = runRules(parseInput(dir)[0]!, { now: NOW });
    const perm = report.findings.filter((f) => f.ruleId === "IOS-PERM-002");
    const { added } = acceptFindings(dir, perm, "Legal is rewriting these texts", { now: NOW });
    expect(added).toBe(perm.length);
    const base = loadBaseline(dir)!;
    const r = applyBaseline(report, base, NOW);
    expect(r.findings.some((f) => f.ruleId === "IOS-PERM-002")).toBe(false);
    expect(r.accepted).toHaveLength(perm.length);
    expect(r.summary.warning).toBe(report.summary.warning - perm.length);
    expect(toText([r])).toMatch(/Accepted in \.okayed\/baseline\.json[\s\S]*Legal is rewriting/);
    expect(toMarkdown([r])).toMatch(/accepted in \.okayed\/baseline\.json \(not scored\)/);
    expect(r.facts.notAudited.join()).toMatch(/findings accepted in \.okayed\/baseline\.json/);
    // The dashboard upload keeps the summary note but not the full list.
    expect(JSON.stringify(toUploadPayload([r], { source: "cli" }))).not.toContain("acceptedReason");
    rmSync(dir, { recursive: true, force: true });
  });
  it("accepted blockers expire and come back; line-number changes still match", () => {
    const dir = copy("ios-fail");
    const report = runRules(parseInput(dir)[0]!, { now: NOW });
    acceptFindings(dir, report.findings.filter((f) => f.severity === "blocker"), "ok", { now: NOW });
    const saved = JSON.parse(readFileSync(join(dir, ".okayed", "baseline.json"), "utf8"));
    expect(saved.accepted.every((e: { severity: string; expires?: string }) => e.severity !== "blocker" || e.expires === "2027-05-23")).toBe(true);
    const moved = { ...report, findings: report.findings.map((f) => ({ ...f, evidence: f.evidence.map((e) => ({ ...e, line: (e.line ?? 0) + 7 })) })) };
    expect(applyBaseline(moved, loadBaseline(dir), NOW).summary.blocker).toBe(0);
    expect(applyBaseline(report, loadBaseline(dir), new Date("2027-06-01")).summary.blocker).toBe(report.summary.blocker);
    rmSync(dir, { recursive: true, force: true });
  });
});
