import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CLI = join(__dirname, "..", "dist", "index.js");
const FIX = join(__dirname, "..", "..", "..", "fixtures");
type Reply = { id: number | null; result?: { tools?: { name: string }[]; content?: { text: string }[]; isError?: boolean; protocolVersion?: string }; error?: { code: number } };
const talk = (...msgs: (object | string)[]): Reply[] => {
  const r = spawnSync("node", [CLI, "mcp"], { encoding: "utf8", input: msgs.map((m) => (typeof m === "string" ? m : JSON.stringify({ jsonrpc: "2.0", ...m }))).join("\n") + "\n" });
  expect(r.status).toBe(0);
  return r.stdout.trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as Reply);
};
const call = (id: number, name: string, args: object) => ({ id, method: "tools/call", params: { name, arguments: args } });

describe("okayed mcp", () => {
  it("handshakes, stays quiet for notifications and lists its tools", () => {
    const r = talk({ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }, { method: "notifications/initialized" }, { id: 2, method: "tools/list" });
    expect(r.map((x) => x.id)).toEqual([1, 2]);
    expect(r[0]!.result!.protocolVersion).toBe("2025-06-18");
    expect(r[1]!.result!.tools!.map((t) => t.name)).toEqual(["okayed_scan", "okayed_fix", "okayed_rules", "okayed_deadlines", "okayed_privacy_draft", "okayed_review_notes"]);
  });
  it("scans a project, finds rules by store error code, and answers errors instead of dying", () => {
    const r = talk(call(1, "okayed_scan", { path: join(FIX, "ios-fail") }), call(2, "okayed_rules", { query: "ITMS-90717" }), call(3, "okayed_scan", { path: "/does/not/exist" }), call(4, "nope", {}), "not json", { id: 5, method: "ping" });
    expect(r[0]!.result!.content![0]!.text).toContain("IOS-PERM-001");
    expect(r[1]!.result!.content![0]!.text).toMatch(/^IOS-ICON-001/);
    expect(r[2]!.result!.isError).toBe(true);
    expect(r[3]!.error!.code).toBe(-32602);
    expect(r[4]!.error!.code).toBe(-32700);
    expect(r[5]!.result).toEqual({});
  });
  it("changes files only when asked to write", () => {
    const dir = mkdtempSync(join(tmpdir(), "okayed-mcp-"));
    cpSync(join(FIX, "ios-fail"), dir, { recursive: true });
    const before = talk(call(1, "okayed_fix", { path: dir }))[0]!.result!.content![0]!.text;
    const created = before.match(/create (\S+PrivacyInfo\.xcprivacy)/)?.[1];
    expect(before).toContain("Can fix");
    if (created) expect(existsSync(join(dir, created))).toBe(false);
    expect(talk(call(1, "okayed_fix", { path: dir, write: true }))[0]!.result!.content![0]!.text).toContain("Fixed:");
    if (created) expect(existsSync(join(dir, created))).toBe(true);
  });
});
