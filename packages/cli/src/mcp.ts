import { createInterface } from "node:readline";
import { existsSync, statSync } from "node:fs";
import { resolve } from "node:path";
import {
  BUILTIN_RULES,
  VERSION,
  applyBaseline,
  applyFixes,
  deadlines,
  loadBaseline,
  parseInput,
  planFixes,
  privacyDraft,
  reviewNotes,
  runRules,
  toMarkdown,
  type MacDistribution,
  type Platform,
} from "@okayed/core";

/**
 * `okayed mcp`: a Model Context Protocol server over stdio, so AI coding tools (Claude Code, Cursor, Windsurf…)
 * can check an app, read the rules and apply the safe fixes. Everything runs on this machine; nothing is uploaded.
 */
type Args = Record<string, unknown>;
type Tool = { name: string; description: string; inputSchema: object; annotations: object; run: (a: Args) => string };

const PATH = { type: "string", description: "Project folder, or a built .ipa, .apk, .aab, Mac .app or .pkg. Default: the current folder." };
const PLATFORM = { type: "string", enum: ["ios", "macos", "android"], description: "Only this platform of a multi-platform repo." };
const DIST = { type: "string", enum: ["app-store", "direct"], description: "macOS only: Mac App Store rules, or direct download (Developer ID)." };
const APP = { type: "object", properties: { path: PATH, platform: PLATFORM, distribution: DIST } };

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
function parse(a: Args) {
  const platform = str(a.platform);
  if (platform && !["ios", "macos", "android"].includes(platform)) throw new Error(`Unknown platform ${platform}`);
  const distribution = str(a.distribution);
  if (distribution && !["app-store", "direct"].includes(distribution)) throw new Error(`Unknown distribution ${distribution}`);
  const target = resolve(str(a.path) ?? ".");
  return { target, facts: parseInput(target, { platform: platform as Platform | undefined, distribution: distribution as MacDistribution | undefined }) };
}
const each = (a: Args, f: (facts: ReturnType<typeof parseInput>[number]) => string) => parse(a).facts.map(f).join("\n\n");

export const TOOLS: Tool[] = [
  {
    name: "okayed_scan",
    description: "Check an iOS, macOS or Android app (project or built file) for problems that get it rejected by the App Store, Mac App Store or Google Play. Returns every finding with file, line and how to fix it. Run it after changing Info.plist, entitlements, the Android manifest, Gradle files, permissions, SDKs, login, payments or AI features, and before a release.",
    inputSchema: APP,
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: (a) => {
      const { target, facts } = parse(a);
      const dir = existsSync(target) && statSync(target).isDirectory() && !/\.app$/.test(target) ? target : process.cwd();
      return toMarkdown(facts.map((f) => applyBaseline(runRules(f), loadBaseline(dir)))).replace("<!-- okayed-report -->\n", "");
    },
  },
  {
    name: "okayed_fix",
    description: "Fix what can be fixed safely (privacy manifest, Android foreground-service permissions and similar mechanical fixes). Without write it only lists the changes; with write it edits the project files. Also lists what needs a person.",
    inputSchema: { type: "object", properties: { ...APP.properties, write: { type: "boolean", description: "Apply the changes. Default false: only show them." } } },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    run: (a) => each(a, (f) => {
      const plan = planFixes(f, runRules(f));
      if (a.write === true) applyFixes(f.root, plan.actions);
      return [
        `## ${f.platform} ${f.bundleId ?? ""}`,
        plan.actions.length ? `${a.write === true ? "Fixed" : "Can fix (call again with write: true)"}:` : "Nothing Okayed can fix automatically.",
        ...plan.actions.map((x) => `- [${x.ruleId}] ${x.summary} (${x.kind} ${x.file})${x.notes.map((n) => `\n  - ${n}`).join("")}`),
        ...(plan.manual.length ? ["Needs a person:", ...plan.manual.map((m) => `- [${m.ruleId}] ${m.message}${m.where ? ` (${m.where})` : ""}\n  Fix: ${m.fix}`)] : []),
      ].join("\n");
    }),
  },
  {
    name: "okayed_rules",
    description: "Look up Okayed's rules by ID, store error code (ITMS-…), guideline number or words. Each has the official source and how to fix it.",
    inputSchema: { type: "object", properties: { query: { type: "string", description: "Rule ID, error code, guideline number or words. Empty lists all rules." } } },
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: (a) => ruleLookup(str(a.query)),
  },
  {
    name: "okayed_deadlines",
    description: "Dated store requirements (target API level, SDK versions, Billing Library, 16 KB pages…) that apply to this app and whether it meets them.",
    inputSchema: APP,
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: (a) => each(a, (f) => [`## ${f.platform} ${f.bundleId ?? ""}`, ...(deadlines(f).map((d) => `- ${d.status.toUpperCase()} ${d.date} ${d.title}: ${d.detail}`))].join("\n")),
  },
  {
    name: "okayed_privacy_draft",
    description: "Draft the App Store privacy label or Google Play Data safety answers from what the build actually contains. A person must confirm it.",
    inputSchema: APP,
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: (a) => each(a, (f) => privacyDraft(f)?.markdown ?? "Nothing to draft."),
  },
  {
    name: "okayed_review_notes",
    description: "Draft notes for App Review: demo account, why each entitlement is used, AI features, account deletion.",
    inputSchema: APP,
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: (a) => each(a, (f) => reviewNotes(f).markdown),
  },
];

/** Rules matching a query, as text. Also used by `okayed rules`. */
export function ruleLookup(query?: string): string {
  const q = query?.toLowerCase().split(/\s+/).filter(Boolean) ?? [];
  const exact = BUILTIN_RULES.filter((r) => r.id.toLowerCase() === query?.toLowerCase() || r.storeCodes?.some((c) => c.toLowerCase() === query?.toLowerCase()));
  const list = exact.length ? exact : BUILTIN_RULES.filter((r) => {
    const text = [r.id, r.title, r.guideline, r.fix, r.platform, ...(r.storeCodes ?? [])].join(" ").toLowerCase();
    return q.every((w) => text.includes(w));
  });
  if (!list.length) return `No rule matches "${query}".`;
  if (!q.length) return list.map((r) => `${r.id.padEnd(14)} ${r.severity.padEnd(8)} ${r.platform.padEnd(8)} ${r.title}`).join("\n");
  return list.slice(0, 12).map((r) => `${r.id} (${r.severity}, ${r.platform}) ${r.title}\n  ${[r.guideline, ...(r.storeCodes ?? [])].join(" · ")}\n  Fix: ${r.fix}\n  ${r.sourceUrl}`).join("\n\n") + (list.length > 12 ? `\n\n…and ${list.length - 12} more.` : "");
}

const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
type Rpc = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Args };

/** Answer one JSON-RPC message. Undefined for notifications, which get no reply. */
export function handle(msg: Rpc): object | undefined {
  if (msg.id === undefined || msg.id === null) return undefined;
  const ok = (result: object) => ({ jsonrpc: "2.0", id: msg.id, result });
  const err = (code: number, message: string) => ({ jsonrpc: "2.0", id: msg.id, error: { code, message } });
  switch (msg.method) {
    case "initialize": {
      const asked = String(msg.params?.protocolVersion ?? "");
      return ok({
        protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0],
        capabilities: { tools: {} },
        serverInfo: { name: "okayed", version: VERSION },
        instructions: "Okayed checks apps against App Store, Mac App Store and Google Play rules on this machine. Rules decide findings; 'certain' findings are facts, 'likely' ones need a look. It reduces rejection risk; it can't guarantee approval.",
      });
    }
    case "ping":
      return ok({});
    case "tools/list":
      return ok({ tools: TOOLS.map(({ run: _run, ...t }) => t) });
    case "tools/call": {
      const tool = TOOLS.find((t) => t.name === msg.params?.name);
      if (!tool) return err(-32602, `Unknown tool ${String(msg.params?.name)}`);
      const args = msg.params?.arguments;
      try {
        return ok({ content: [{ type: "text", text: tool.run(args && typeof args === "object" ? (args as Args) : {}) }] });
      } catch (e) {
        return ok({ content: [{ type: "text", text: `okayed: ${(e as Error).message}` }], isError: true });
      }
    }
    default:
      return err(-32601, `Method not found: ${msg.method}`);
  }
}

export function serveMcp(): Promise<number> {
  return new Promise((done) => {
    const send = (m: object) => process.stdout.write(JSON.stringify(m) + "\n");
    createInterface({ input: process.stdin, terminal: false })
      .on("line", (line) => {
        if (!line.trim()) return;
        let msg: Rpc;
        try {
          msg = JSON.parse(line) as Rpc;
        } catch {
          return send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
        }
        const reply = msg && typeof msg === "object" && !Array.isArray(msg) ? handle(msg) : { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid request" } };
        if (reply) send(reply);
      })
      .on("close", () => done(0));
  });
}
