import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { AiError } from "./types";
import type { AiRpc } from "./service";

export const json = (status: number, body: unknown) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

const STATUS: Record<AiError["code"], number> = {
  not_configured: 503,
  limit: 429,
  invalid_output: 502,
  refused: 422,
  upstream: 502,
  not_found: 404,
  bad_request: 400,
};

export function aiErrorResponse(e: unknown): Response {
  if (e instanceof AiError) return json(STATUS[e.code], { error: e.message, code: e.code });
  console.error("AI request failed", e);
  return json(500, { error: "Something went wrong. Try again.", code: "upstream" });
}

/** supabase-js rpc as the signed-in user (RLS and the membership checks in SQL still apply). */
export function supabaseRpc(supabase: SupabaseClient): AiRpc {
  return async (fn, args) => {
    const { data, error } = await supabase.rpc(fn, args);
    return { data, error: error ? { code: error.code, message: error.message } : null };
  };
}
