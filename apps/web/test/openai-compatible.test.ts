import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import { BUILTIN_RULES } from "@shipcheck/core";
import { getProvider } from "../lib/ai";
import { OpenAICompatibleProvider, extractJson } from "../lib/ai/providers/openai-compatible";
import { runStructured } from "../lib/ai/run";
import { EXPLAIN_SCHEMA, validateExplanation } from "../lib/ai/explain";
import { AiError } from "../lib/ai/types";

/** A local stand-in for an OpenAI-compatible API (runcrate, Vercel AI Gateway, OpenRouter…). */

type Seen = { auth?: string; log?: string; body: any };
let server: Server;
let base = "";
let seen: Seen[] = [];
let reply: { status: number; content?: string } = { status: 200, content: "{}" };

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      seen.push({ auth: req.headers.authorization, log: req.headers["x-runcrate-log"] as string | undefined, body: JSON.parse(body || "{}") });
      res.setHeader("content-type", "application/json");
      if (reply.status !== 200) return res.writeHead(reply.status).end(JSON.stringify({ error: { message: "nope" } }));
      res.end(
        JSON.stringify({
          id: "c1",
          object: "chat.completion",
          created: 0,
          model: "Qwen/Qwen3.8-Flash",
          choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: reply.content } }],
          usage: { prompt_tokens: 1200, completion_tokens: 300, total_tokens: 1500 },
        }),
      );
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`;
});
afterAll(() => server.close());

const rule = BUILTIN_RULES.find((r) => r.id === "IOS-PERM-001")!;
const GOOD = {
  summary: "Your code asks for the camera, but Info.plist has no purpose string.",
  why: "Apple rejects this at upload (ITMS-90683, Apple 5.1.1).",
  steps: ["Add NSCameraUsageDescription to Info.plist."],
  code: { language: "xml", file: "Info.plist", snippet: "<key>NSCameraUsageDescription</key>" },
  caveats: "",
};
const provider = (structured?: "json_schema" | "prompt") =>
  new OpenAICompatibleProvider({ baseURL: base, apiKey: "rc_live_test", model: "Qwen/Qwen3.8-Flash", structured, headers: { "X-Runcrate-Log": "off" }, timeoutMs: 5000 });

describe("OpenAI-compatible provider", () => {
  it("sends the model, key, no-logging header and the schema in the prompt", async () => {
    seen = [];
    reply = { status: 200, content: "```json\n" + JSON.stringify(GOOD) + "\n```" };
    const { value, response } = await runStructured(
      provider(),
      { kind: "explain", system: "SYSTEM", prompt: "PROMPT", schema: EXPLAIN_SCHEMA },
      validateExplanation({ guideline: rule.guideline, store_codes: rule.storeCodes ?? [] }),
    );
    expect(value).toEqual(GOOD); // markdown fences stripped
    expect(response).toMatchObject({ provider: "openai-compatible", model: "Qwen/Qwen3.8-Flash", inputTokens: 1200, outputTokens: 300 });
    const req = seen[0]!;
    expect(req.auth).toBe("Bearer rc_live_test");
    expect(req.log).toBe("off");
    expect(req.body.model).toBe("Qwen/Qwen3.8-Flash");
    expect(req.body.response_format).toBeUndefined();
    expect(req.body.messages[0].content).toContain("SYSTEM");
    expect(req.body.messages[0].content).toContain('"summary"'); // schema included
    expect(req.body.messages[1]).toEqual({ role: "user", content: "PROMPT" });
  });

  it("uses response_format json_schema only when asked to", async () => {
    seen = [];
    reply = { status: 200, content: JSON.stringify(GOOD) };
    await provider("json_schema").generate({ kind: "explain", system: "S", prompt: "P", schema: EXPLAIN_SCHEMA });
    expect(seen[0]!.body.response_format).toMatchObject({ type: "json_schema", json_schema: { name: "shipcheck_explain", strict: true } });
  });

  it("maps a bad key and a used-up allowance to clear errors", async () => {
    reply = { status: 401 };
    expect(((await provider().generate({ kind: "explain", system: "", prompt: "", schema: {} }).catch((e) => e)) as AiError).code).toBe("not_configured");
    reply = { status: 429 };
    const err = (await provider().generate({ kind: "explain", system: "", prompt: "", schema: {} }).catch((e) => e)) as AiError;
    expect(err.code).toBe("upstream");
    expect(err.message).toMatch(/limit is used up/);
    reply = { status: 200, content: "{}" };
  });

  it("finds the JSON object even with text around it", () => {
    expect(extractJson('Sure! {"a":1} Hope that helps')).toBe('{"a":1}');
    expect(extractJson('```\n{"a":1}\n```')).toBe('{"a":1}');
  });
});

describe("selecting the provider from settings", () => {
  const env = { AI_PROVIDER: "openai-compatible", AI_BASE_URL: "https://api.runcrate.ai/v1", AI_API_KEY: "rc_live_x", AI_MODEL: "Qwen/Qwen3.8-Flash" };
  it("builds the adapter when base URL, key and model are set", () => {
    const p = getProvider(env);
    expect(p?.name).toBe("openai-compatible");
    expect(p?.model).toBe("Qwen/Qwen3.8-Flash");
  });
  it("stays off when something is missing or the URL isn't https", () => {
    expect(getProvider({ ...env, AI_API_KEY: "" })).toBeNull();
    expect(getProvider({ ...env, AI_MODEL: undefined })).toBeNull();
    expect(getProvider({ ...env, AI_BASE_URL: "http://api.example.com/v1" })).toBeNull();
  });
});
