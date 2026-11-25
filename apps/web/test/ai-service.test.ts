import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { BUILTIN_RULES } from "@okayed/core";
import { as, createUser, fixtureReports, freshDb, user } from "./db";
import type { FindingRow } from "../lib/data";
import { DemoProvider } from "../lib/ai/providers/demo";
import { getProvider } from "../lib/ai";
import { explainFinding, draftReply, getQuota, parseRejection, type AiRpc } from "../lib/ai/service";
import { validateExplanation } from "../lib/ai/explain";
import { inventedCitations } from "../lib/ai/guard";
import { matchRules, redact, validateRejection } from "../lib/ai/rejection";
import { AiError, type AiProvider, type AiRequest, type AiResponse } from "../lib/ai/types";

let db: PGlite;
let owner: string;
let orgId: string;

/** supabase-js style rpc for the AI functions, executed as the signed-in user. */
const rpcFor = (uid: string): AiRpc => async (fn, args) => {
  const sig: Record<string, string> = {
    ai_cache_lookup: "$1, $2, $3",
    ai_reserve: "$1",
    ai_quota: "$1",
    ai_record: "$1, $2, $3, $4::jsonb, $5, $6, $7, $8",
  };
  const order: Record<string, string[]> = {
    ai_cache_lookup: ["p_org", "p_kind", "p_key"],
    ai_reserve: ["p_org"],
    ai_quota: ["p_org"],
    ai_record: ["p_org", "p_kind", "p_key", "p_content", "p_provider", "p_model", "p_input_tokens", "p_output_tokens"],
  };
  const values = order[fn]!.map((k) => (k === "p_content" ? JSON.stringify(args[k]) : args[k]));
  try {
    const r = await as(db, user(uid), (tx) => tx.query<{ r: unknown }>(`select public.${fn}(${sig[fn]}) as r`, values));
    return { data: r.rows[0]?.r ?? null, error: null };
  } catch (e) {
    const err = e as { code?: string; message: string };
    return { data: null, error: { code: err.code, message: err.message } };
  }
};

/** Fake provider that replays scripted answers and counts calls. */
class Scripted implements AiProvider {
  readonly name = "fake";
  readonly model = "fake-1";
  calls: AiRequest[] = [];
  constructor(private answers: unknown[]) {}
  async generate(req: AiRequest): Promise<AiResponse> {
    this.calls.push(req);
    const a = this.answers[Math.min(this.calls.length - 1, this.answers.length - 1)];
    return { text: typeof a === "string" ? a : JSON.stringify(a), provider: this.name, model: this.model, inputTokens: 1000, outputTokens: 300 };
  }
}

const GOOD = {
  summary: "Your code asks for the camera, but Info.plist has no purpose string for it.",
  why: "Apple rejects this at upload (ITMS-90683, Apple 5.1.1).",
  steps: ["Add NSCameraUsageDescription to Info.plist."],
  code: { language: "xml", file: "Demo/Info.plist", snippet: "<key>NSCameraUsageDescription</key>" },
  caveats: "",
};

let finding: FindingRow;
const ctx = { platform: "ios", framework: "native", inputKind: "xcode-project" };

function toRow(f: (typeof BUILTIN_RULES)[number], i = 1): FindingRow {
  return {
    id: i,
    rule_id: f.id,
    severity: f.severity,
    confidence: f.confidence,
    message: `Sample message for ${f.id}`,
    file: "Demo/Scanner.swift",
    line: 9,
    evidence: [{ file: "Demo/Scanner.swift", line: 9, detail: "AVCaptureDeviceInput" }],
    title: f.title,
    guideline: f.guideline,
    fix: f.fix,
    source_url: f.sourceUrl,
    store_codes: f.storeCodes ?? [],
  };
}

beforeAll(async () => {
  db = await freshDb();
  owner = await createUser(db, "owner@a.test");
  orgId = (await as(db, user(owner), (tx) => tx.query<{ id: string }>("select public.create_organization('A', 'org-a') as id"))).rows[0]!.id;
  const report = fixtureReports()[0]!;
  const f = report.findings.find((x) => x.ruleId === "IOS-PERM-001")!;
  finding = {
    id: 1,
    rule_id: f.ruleId,
    severity: f.severity,
    confidence: f.confidence,
    message: f.message,
    file: f.evidence[0]?.file ?? null,
    line: f.evidence[0]?.line ?? null,
    evidence: f.evidence,
    title: f.rule.title,
    guideline: f.rule.guideline,
    fix: f.rule.fix,
    source_url: f.rule.sourceUrl,
    store_codes: f.rule.storeCodes ?? [],
  };
});

describe("Explain & fix", () => {
  it("calls the AI once, then serves the cached answer for free", async () => {
    const p = new Scripted([GOOD]);
    const first = await explainFinding({ provider: p, rpc: rpcFor(owner) }, orgId, finding, ctx);
    expect(first).toMatchObject({ cached: false, value: GOOD });
    const second = await explainFinding({ provider: p, rpc: rpcFor(owner) }, orgId, finding, ctx);
    expect(second.cached).toBe(true);
    expect(p.calls).toHaveLength(1);
    expect(await getQuota(rpcFor(owner), orgId)).toMatchObject({ used: 1, limit: 10 });
  });

  it("the prompt carries the rule's guideline, codes, source link and evidence", async () => {
    const p = new Scripted([GOOD]);
    await explainFinding({ provider: p, rpc: rpcFor(owner) }, orgId, { ...finding, message: finding.message + " (variant)" }, ctx);
    const prompt = p.calls[0]!.prompt;
    expect(prompt).toContain("guideline: Apple 5.1.1");
    expect(prompt).toContain("ITMS-90683");
    expect(prompt).toContain(finding.source_url!);
    expect(prompt).toContain("Demo/Scanner.swift:9");
  });

  it("retries once when the answer is malformed, then succeeds", async () => {
    const p = new Scripted(["not json", GOOD]);
    const r = await explainFinding({ provider: p, rpc: rpcFor(owner) }, orgId, { ...finding, message: "retry case" }, ctx);
    expect(r.value).toEqual(GOOD);
    expect(p.calls).toHaveLength(2);
    expect(p.calls[1]!.prompt).toContain("previous answer was rejected");
  });

  it("rejects answers that invent a guideline number or store code, and doesn't charge for them", async () => {
    const before = (await getQuota(rpcFor(owner), orgId)).used;
    const invented = { ...GOOD, why: "This breaks Guideline 4.3 and triggers ITMS-91053." };
    const p = new Scripted([invented, invented]);
    const err = await explainFinding({ provider: p, rpc: rpcFor(owner) }, orgId, { ...finding, message: "invented case" }, ctx).catch((e) => e);
    expect(err).toBeInstanceOf(AiError);
    expect((err as AiError).code).toBe("invalid_output");
    expect(p.calls).toHaveLength(2);
    expect((await getQuota(rpcFor(owner), orgId)).used).toBe(before);
  });

  it("stops at the plan's monthly limit without calling the AI", async () => {
    await db.query("insert into public.ai_usage (org_id, kind, cached) select $1, 'explain', false from generate_series(1, 20)", [orgId]);
    const p = new Scripted([GOOD]);
    const err = await explainFinding({ provider: p, rpc: rpcFor(owner) }, orgId, { ...finding, message: "over limit" }, ctx).catch((e) => e);
    expect((err as AiError).code).toBe("limit");
    expect(p.calls).toHaveLength(0);
    // Cached answers still work after the limit.
    expect((await explainFinding({ provider: p, rpc: rpcFor(owner) }, orgId, finding, ctx)).cached).toBe(true);
    await db.query("delete from public.ai_usage where org_id = $1", [orgId]);
  });

  it("says clearly when no AI provider is set up", async () => {
    const err = await explainFinding({ provider: null, rpc: rpcFor(owner) }, orgId, finding, ctx).catch((e) => e);
    expect((err as AiError).code).toBe("not_configured");
  });

  it("another org's member can't use or read this org's answers", async () => {
    const stranger = await createUser(db, "x@b.test");
    const err = await explainFinding({ provider: new Scripted([GOOD]), rpc: rpcFor(stranger) }, orgId, finding, ctx).catch((e) => e);
    expect((err as AiError).code).toBe("not_found");
  });
});

describe("answers never invent what the app does", () => {
  it("rejects a purpose string that claims a feature, accepts one with a blank to fill in", () => {
    const base = { summary: "The camera text is missing from Info.plist.", why: "Apple rejects builds without it.", steps: ["Add the key."], caveats: "" };
    const v = validateExplanation({ rule_id: "IOS-PERM-001", guideline: "Apple 5.1.1", store_codes: [] });
    const snip = (t: string) => ({ ...base, code: { language: "xml", file: "Info.plist", snippet: `<key>NSCameraUsageDescription</key>\n<string>${t}</string>` } });
    expect(v(snip("Scan receipts to add expenses."))).toMatchObject({ ok: false });
    expect(v(snip("Use the camera to [what your users capture]."))).toMatchObject({ ok: true });
  });
});

describe("demo answers (written ahead of time, no key needed)", () => {
  it("every built-in rule has a demo explanation that passes the same checks as a real answer", async () => {
    const demo = new DemoProvider();
    for (const rule of BUILTIN_RULES) {
      const row = toRow(rule);
      const res = await demo.generate({ kind: "explain", system: "", prompt: "<evidence>\n- Demo/Info.plist:3\n</evidence>", schema: {}, demoKey: rule.id });
      const v = validateExplanation(row)(JSON.parse(res.text));
      expect(v.ok, `${rule.id}: ${v.ok ? "" : v.errors.join("; ")}`).toBe(true);
    }
  });
});

describe("guideline guard", () => {
  it("allows the rule's own guideline and codes, blocks others", () => {
    const allowed = { guidelines: ["Apple 5.1.1(ii)"], storeCodes: ["ITMS-90683"] };
    expect(inventedCitations("Apple 5.1.1(ii) asks for a clear purpose. See ITMS-90683.", allowed)).toEqual([]);
    expect(inventedCitations("Guideline 5.1.1 covers this.", allowed)).toEqual([]);
    expect(inventedCitations("Guideline 2.1 and ITMS-91061 apply.", allowed)).toHaveLength(2);
    expect(inventedCitations("Upgrade SDWebImage to 5.19.0.", allowed)).toEqual([]); // version numbers aren't guidelines
  });
});

const EMAIL = `From: App Store Review <noreply@apple.com>
Hello Jane Smith,

Submission ID: 7f1c9a2e-1111-2222-3333-444455556666
Guideline 5.1.1 - Legal - Privacy - Data Collection and Storage

Issue Description
Your app requests the user's consent to access the camera, but doesn't sufficiently explain the use of the camera in the purpose string.

ITMS-90683: Missing purpose string in Info.plist

Call us at +1 (408) 555-0199 or reply to jane.smith@acme-studio.com.
https://appstoreconnect.apple.com/apps/123456/appstore?token=abc

Best regards,
Jane Smith
Acme Studio`;

describe("rejection parser", () => {
  it("removes personal details before the AI or the database sees them", () => {
    const r = redact(EMAIL);
    for (const secret of ["Jane", "acme-studio", "555-0199", "7f1c9a2e", "token=abc", "Acme Studio"]) expect(r).not.toContain(secret);
    expect(r).toContain("Guideline 5.1.1");
    expect(r).toContain("ITMS-90683");
  });

  it("only accepts guideline numbers and codes that appear in the email", () => {
    const v = validateRejection(redact(EMAIL));
    const base = { platform: "ios", guidelines: ["5.1.1"], storeCodes: ["ITMS-90683"], summary: "Camera purpose string too vague.", rootCause: "x", trigger: "x", fix: "x" };
    expect(v(base).ok).toBe(true);
    expect(v({ ...base, guidelines: ["5.1.1", "2.1"] }).ok).toBe(false);
    expect(v({ ...base, fix: "Also check Guideline 4.2." }).ok).toBe(false);
  });

  it("links rules by code, not by the AI: ITMS-90683 → IOS-PERM-001", () => {
    expect(matchRules({ platform: "ios", guidelines: ["5.1.1"], storeCodes: ["ITMS-90683"] })).toEqual(["IOS-PERM-001"]);
    const byGuideline = matchRules({ platform: "ios", guidelines: ["5.1.1"], storeCodes: [] });
    expect(byGuideline).toContain("IOS-PERM-001");
    expect(byGuideline.every((id) => id.startsWith("IOS-"))).toBe(true);
    expect(matchRules({ platform: "android", guidelines: ["5.1.1"], storeCodes: [] })).toEqual([]);
    // With the rejection's text, only rules about its topic are linked (seen live: 5.1.1 linked 7 rules, Play linked none).
    const camera = matchRules({ platform: "ios", guidelines: ["5.1.1"], storeCodes: [], summary: "The camera purpose string was too vague.", rootCause: "The usage description doesn't sufficiently explain why the app needs camera access.", trigger: "", fix: "" });
    expect(camera).toContain("IOS-PERM-002");
    expect(camera).not.toContain("IOS-ACCT-001");
    expect(camera).not.toContain("IOS-PRIV-006");
    expect(matchRules({ platform: "android", guidelines: [], storeCodes: [], summary: "FOREGROUND_SERVICE_LOCATION was declared but the Play Console foreground service declaration was never filled out.", rootCause: "", trigger: "", fix: "" })).toEqual(["AND-FGS-001"]);
    expect(matchRules({ platform: "ios", guidelines: ["2.1"], storeCodes: [], summary: "The app crashed on launch on iPad.", rootCause: "Launch crash.", trigger: "", fix: "" })).toEqual([]); // not something we check: no link, no inflated accuracy
    expect(matchRules({ platform: "unknown", guidelines: [], storeCodes: [], summary: "Invoice attached.", rootCause: "No rejection.", trigger: "", fix: "" })).toEqual([]);
  });

  it("parses end to end with caching and drafts a reply that cites only the rejection's guideline", async () => {
    const parsed = { platform: "ios", guidelines: ["5.1.1"], storeCodes: ["ITMS-90683"], summary: "The camera purpose string doesn't explain the use.", rootCause: "Vague purpose string.", trigger: "NSCameraUsageDescription text.", fix: "Rewrite it to name the feature." };
    const p = new Scripted([parsed]);
    const r = await parseRejection({ provider: p, rpc: rpcFor(owner) }, orgId, EMAIL);
    expect(r.value.linkedRuleIds).toEqual(["IOS-PERM-001"]);
    expect(p.calls[0]!.prompt).not.toContain("Jane");
    expect((await parseRejection({ provider: p, rpc: rpcFor(owner) }, orgId, EMAIL)).cached).toBe(true);

    const rejection = { id: "00000000-0000-0000-0000-000000000001", platform: "ios", guidelines: ["5.1.1"], store_codes: ["ITMS-90683"], summary: parsed.summary, root_cause: parsed.rootCause, fix: parsed.fix };
    const bad = new Scripted([{ reply: "Hello, we fixed Guideline 2.1 issues in the new build and everything is resolved now, thank you for your time and patience.", checklist: ["x"] }]);
    expect(((await draftReply({ provider: bad, rpc: rpcFor(owner) }, orgId, rejection, "").catch((e) => e)) as AiError).code).toBe("invalid_output");
    const demo = await draftReply({ provider: new DemoProvider(), rpc: rpcFor(owner) }, orgId, rejection, "Rewrote the camera purpose string.");
    expect(demo.value.reply).toContain("Rewrote the camera purpose string.");
  });

  it("rejects text that is too short", async () => {
    const err = await parseRejection({ provider: new DemoProvider(), rpc: rpcFor(owner) }, orgId, "rejected").catch((e) => e);
    expect((err as AiError).code).toBe("bad_request");
  });
});

describe("provider selection", () => {
  it("demo in development, off in production without a key, Claude Opus 5.5 high with a key", () => {
    expect(getProvider({ NODE_ENV: "development" })?.name).toBe("demo");
    expect(getProvider({ NODE_ENV: "production" })).toBeNull();
    const claude = getProvider({ NODE_ENV: "production", ANTHROPIC_API_KEY: "sk-test" });
    expect(claude?.name).toBe("anthropic");
    expect(claude?.model).toBe("claude-opus-5-5");
    expect(getProvider({ AI_PROVIDER: "anthropic" })).toBeNull(); // no key → not configured
    expect(getProvider({ AI_PROVIDER: "off", ANTHROPIC_API_KEY: "sk-test" })).toBeNull();
  });
});

describe("demo code file label", () => {
  it("labels the snippet with the file it belongs in, not an unrelated evidence file", async () => {
    const demo = new DemoProvider();
    const swift = JSON.parse((await demo.generate({ kind: "explain", system: "", prompt: "<evidence>\n- Demo/Scanner.swift:9 — AVCaptureDeviceInput\n</evidence>", schema: {}, demoKey: "IOS-PERM-001" })).text);
    expect(swift.code.file).toBe("Info.plist");
    const plist = JSON.parse((await demo.generate({ kind: "explain", system: "", prompt: "<evidence>\n- Demo/Info.plist:7\n</evidence>", schema: {}, demoKey: "IOS-PERM-002" })).text);
    expect(plist.code.file).toBe("Demo/Info.plist");
  });
});

describe("limit message", () => {
  it("is plain English, not the database text", async () => {
    await db.query("insert into public.ai_usage (org_id, kind, cached) select $1, 'explain', false from generate_series(1, 20)", [orgId]);
    const err = (await explainFinding({ provider: new DemoProvider(), rpc: rpcFor(owner) }, orgId, { ...finding, message: "limit text" }, ctx).catch((e) => e)) as AiError;
    expect(err.message).toBe("You've used all of this month's AI requests on the Free plan. Saved answers still work, and the count resets on the 1st.");
    await db.query("delete from public.ai_usage where org_id = $1", [orgId]);
  });
});
