import "server-only";
import { cache } from "react";
import { createServerClient } from "@supabase/ssr";
import { createClient as createPlainClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { supabaseEnv } from "../env";

/** Supabase client acting as the signed-in user (cookies), for Server Components, Actions and Route Handlers. */
export async function createClient() {
  // Read cookies first: it marks the route dynamic, so `next build` never tries to prerender it.
  const store = await cookies();
  const { url, key } = supabaseEnv();
  return createServerClient(url, key, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) store.set(name, value, options);
        } catch {
          // Called from a Server Component: the proxy refreshes the session instead.
        }
      },
    },
  });
}

/** Client with no session, for the token-authenticated upload API. RLS still applies (anon role). */
export function createAnonClient() {
  const { url, key } = supabaseEnv();
  return createPlainClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/**
 * The signed-in user, verified with Supabase Auth (not just decoded from the cookie).
 * Cached per request so layouts and pages share one round trip.
 */
export const getUser = cache(async () => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  return { supabase, user: data.user };
});
