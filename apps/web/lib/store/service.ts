import { planLimitMessage } from "../plans";
import { AscError, findApp, listApps, validateCredentials, type AscApp, type AscCredentials, type FetchLike } from "./asc";
import { decryptSecret, encryptSecret } from "./crypto";

/**
 * Store connections: everything the dashboard does with an App Store Connect key.
 * Database and network are injected (supabase-js rpc and fetch in the app, PGlite and a
 * fake Apple in tests). The decrypted key exists only inside these functions, on the server.
 */

export type StoreRpc = (
  fn: "save_store_connection" | "store_connection_ciphertext" | "mark_store_connection",
  args: Record<string, unknown>,
) => Promise<{ data: unknown; error: { code?: string; message: string } | null }>;

export type StoreDeps = { rpc: StoreRpc; fetch: FetchLike; key: Buffer };
export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

const denied = (code?: string) => code === "42501";

/** "Key 2X9R…HF34": enough to recognise the key, useless to anyone else. */
export function keyHint(keyId: string): string {
  const k = keyId.trim();
  return `Key ${k.slice(0, 4)}…${k.slice(-4)}`;
}

/**
 * Validate the pasted key, prove it works with one read-only call to Apple, then store it
 * encrypted. Nothing is saved if Apple rejects it.
 */
export async function connectAsc(orgId: string, creds: AscCredentials, deps: StoreDeps): Promise<Result<{ connectionId: string; apps: AscApp[] }>> {
  const clean = { issuerId: creds.issuerId.trim(), keyId: creds.keyId.trim(), privateKey: creds.privateKey.trim() };
  const problem = validateCredentials(clean);
  if (problem) return { ok: false, error: problem };
  let apps: AscApp[];
  try {
    apps = await listApps(clean, deps.fetch);
  } catch (e) {
    return { ok: false, error: e instanceof AscError ? e.message : "Couldn't check the key with Apple. Try again." };
  }
  const ciphertext = encryptSecret(JSON.stringify(clean), orgId, deps.key);
  const { data, error } = await deps.rpc("save_store_connection", {
    p_org: orgId,
    p_type: "asc",
    p_label: "App Store Connect",
    p_key_hint: keyHint(clean.keyId),
    p_ciphertext: ciphertext,
  });
  if (error) return { ok: false, error: planLimitMessage(error) ?? (denied(error.code) ? "Only owners and admins can connect a store account." : "Couldn't save the connection. Try again.") };
  return { ok: true, value: { connectionId: data as string, apps } };
}

async function loadCreds(connectionId: string, orgId: string, deps: StoreDeps): Promise<Result<AscCredentials>> {
  const { data, error } = await deps.rpc("store_connection_ciphertext", { p_connection: connectionId });
  if (error || typeof data !== "string")
    return { ok: false, error: error && denied(error.code) ? "Only owners and admins can use the App Store Connect key." : "No App Store Connect key is saved." };
  try {
    return { ok: true, value: JSON.parse(decryptSecret(data, orgId, deps.key)) as AscCredentials };
  } catch {
    return { ok: false, error: "The saved key can't be decrypted (the server's encryption key changed). Disconnect and connect it again." };
  }
}

/** Re-check a saved key (read-only) and record the result. */
export async function checkAsc(connectionId: string, orgId: string, deps: StoreDeps): Promise<Result<{ apps: AscApp[] }>> {
  const creds = await loadCreds(connectionId, orgId, deps);
  if (!creds.ok) return creds;
  try {
    const apps = await listApps(creds.value, deps.fetch);
    await deps.rpc("mark_store_connection", { p_connection: connectionId, p_ok: true, p_error: null });
    return { ok: true, value: { apps } };
  } catch (e) {
    const msg = e instanceof AscError ? e.message : "Couldn't reach App Store Connect.";
    // A network blip isn't the key's fault; only record Apple's answers.
    if (e instanceof AscError && e.status) await deps.rpc("mark_store_connection", { p_connection: connectionId, p_ok: false, p_error: msg });
    return { ok: false, error: msg };
  }
}

/** Find one Okayed app in App Store Connect by bundle ID (read-only). */
export async function lookupAscApp(connectionId: string, orgId: string, bundleId: string, deps: StoreDeps): Promise<Result<(AscApp & { url: string }) | null>> {
  const creds = await loadCreds(connectionId, orgId, deps);
  if (!creds.ok) return creds;
  try {
    const app = await findApp(creds.value, bundleId, deps.fetch);
    return { ok: true, value: app && { ...app, url: `https://appstoreconnect.apple.com/apps/${encodeURIComponent(app.id)}` } };
  } catch (e) {
    return { ok: false, error: e instanceof AscError ? e.message : "Couldn't reach App Store Connect." };
  }
}
