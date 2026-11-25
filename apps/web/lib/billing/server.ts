import "server-only";
import { createAnonClient } from "../supabase/server";
import { polarEnv } from "./polar";
import type { BillingDeps, ServiceRpc } from "./service";

export const serviceSecret = (): string | null => ((process.env.SERVICE_SECRET ?? "").length >= 32 ? process.env.SERVICE_SECRET! : null);

/** Server-to-server database calls: no user session, the shared secret is the credential. */
export function serviceRpc(): ServiceRpc {
  const supabase = createAnonClient();
  return async (fn, args) => {
    const { data, error } = await supabase.rpc(fn, args);
    return { data, error: error ? { code: error.code, message: error.message } : null };
  };
}

export function billingDeps(): BillingDeps | null {
  const env = polarEnv();
  const secret = serviceSecret();
  return env && secret ? { env, serviceSecret: secret, rpc: serviceRpc() } : null;
}
