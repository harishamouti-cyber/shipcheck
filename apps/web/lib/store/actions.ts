"use server";

import { revalidatePath } from "next/cache";
import { appleDataType, parseAppPrivacy, parseDataSafetyCsv, type StoreDeclaration } from "@okayed/core";
import { planLimitMessage } from "../plans";
import { createClient } from "../supabase/server";
import { credentialsKey, CredentialsKeyError } from "./crypto";
import { checkAsc, connectAsc, lookupAscApp, type StoreDeps, type StoreRpc } from "./service";

export type StoreState = { error?: string; ok?: string; warnings?: string[]; app?: { name: string; id: string; url: string } | null } | undefined;

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const isId = (s: string) => /^[0-9a-f-]{36}$/.test(s);
const MAX_FILE = 2 * 1024 * 1024;

async function deps(): Promise<{ deps: StoreDeps } | { error: string }> {
  let key: Buffer;
  try {
    key = credentialsKey();
  } catch (e) {
    if (e instanceof CredentialsKeyError)
      return { error: "This Okayed server isn't set up to store store keys yet (STORE_CREDENTIALS_KEY is missing). Ask whoever runs it to add one." };
    throw e;
  }
  const supabase = await createClient();
  const rpc: StoreRpc = async (fn, args) => {
    const { data, error } = await supabase.rpc(fn, args);
    return { data, error: error ? { code: error.code, message: error.message } : null };
  };
  return { deps: { rpc, fetch: (url, init) => fetch(url, init), key } };
}

async function fileText(form: FormData, field: string): Promise<{ text: string; name: string } | null | { error: string }> {
  const f = form.get(field);
  if (!(f instanceof File) || f.size === 0) return null;
  if (f.size > MAX_FILE) return { error: "That file is larger than 2 MB." };
  return { text: await f.text(), name: f.name.slice(0, 200) };
}

/** Owners/admins: paste an App Store Connect API key. It's checked with Apple, encrypted, and never shown again. */
export async function connectApple(_: StoreState, form: FormData): Promise<StoreState> {
  const orgId = str(form, "orgId");
  if (!isId(orgId)) return { error: "Unknown organization." };
  const file = await fileText(form, "keyFile");
  if (file && "error" in file) return { error: file.error };
  const privateKey = file?.text ?? String(form.get("privateKey") ?? "");
  const d = await deps();
  if ("error" in d) return { error: d.error };
  const r = await connectAsc(orgId, { issuerId: str(form, "issuerId"), keyId: str(form, "keyId"), privateKey }, d.deps);
  if (!r.ok) return { error: r.error };
  revalidatePath("/dashboard", "layout");
  const n = r.value.apps.length;
  return { ok: `Connected. Apple accepted the key and shows ${n} app${n === 1 ? "" : "s"} it can read.` };
}

export async function checkApple(_: StoreState, form: FormData): Promise<StoreState> {
  const orgId = str(form, "orgId");
  const connectionId = str(form, "connectionId");
  if (!isId(orgId) || !isId(connectionId)) return { error: "Unknown connection." };
  const d = await deps();
  if ("error" in d) return { error: d.error };
  const r = await checkAsc(connectionId, orgId, d.deps);
  revalidatePath("/dashboard", "layout");
  if (!r.ok) return { error: r.error };
  const n = r.value.apps.length;
  return { ok: `The key works. Apple shows ${n} app${n === 1 ? "" : "s"}.` };
}

export async function disconnectStore(form: FormData) {
  const id = str(form, "connectionId");
  if (!isId(id)) return;
  const supabase = await createClient();
  // RLS lets only owners and admins delete; the encrypted key is deleted with the row.
  await supabase.from("store_connections").delete().eq("id", id);
  revalidatePath("/dashboard", "layout");
}

/** Owners/admins: find this app in App Store Connect by bundle ID, for a link to its App Privacy page. */
export async function lookupAppleApp(_: StoreState, form: FormData): Promise<StoreState> {
  const orgId = str(form, "orgId");
  const connectionId = str(form, "connectionId");
  const bundleId = str(form, "bundleId");
  if (!isId(orgId) || !isId(connectionId)) return { error: "Unknown connection." };
  const d = await deps();
  if ("error" in d) return { error: d.error };
  const r = await lookupAscApp(connectionId, orgId, bundleId, d.deps);
  if (!r.ok) return { error: r.error };
  if (!r.value) return { app: null, error: `App Store Connect has no app with the bundle ID ${bundleId} that this key can see.` };
  return { app: { name: r.value.name, id: r.value.id, url: r.value.url } };
}

async function insertDeclaration(orgId: string, appId: string, store: "app_store" | "google_play", source: "manual" | "csv", decl: StoreDeclaration, details: Record<string, unknown>) {
  const supabase = await createClient();
  const { error } = await supabase.from("store_declarations").insert({
    org_id: orgId,
    app_id: appId,
    store,
    source,
    collects_data: decl.collectsData,
    data_types: decl.collectsData ? decl.dataTypes : [],
    details,
  });
  return error;
}

/** Any member: save the App Store privacy label, ticked in the checklist or uploaded as JSON. */
export async function saveAppPrivacy(_: StoreState, form: FormData): Promise<StoreState> {
  const orgId = str(form, "orgId");
  const appId = str(form, "appId");
  if (!isId(orgId) || !isId(appId)) return { error: "Unknown app." };
  const file = await fileText(form, "labelFile");
  if (file && "error" in file) return { error: file.error };

  let decl: StoreDeclaration;
  let warnings: string[] = [];
  if (file) {
    const r = parseAppPrivacy(file.text, file.name);
    if (!r.ok) return { error: r.error };
    decl = r.declaration;
    warnings = r.warnings;
  } else {
    const none = str(form, "collects") === "none";
    const picked = form.getAll("type").map((t) => appleDataType(String(t))?.key).filter((k): k is string => !!k);
    const types = [...new Set(picked)];
    if (!none && types.length === 0) return { error: "Tick the data types your App Store privacy label lists, or choose “Data Not Collected”." };
    decl = { source: "manual", collectsData: !none, dataTypes: none ? [] : types };
  }
  const error = await insertDeclaration(orgId, appId, "app_store", "manual", decl, { ...(file ? { file: file.name } : {}), ...(warnings.length ? { warnings } : {}) });
  if (error) return { error: planLimitMessage(error) ?? "Couldn't save the label. Only members of this organization can change it." };
  revalidatePath("/dashboard", "layout");
  return { ok: decl.collectsData ? `Saved: ${decl.dataTypes.length} data type${decl.dataTypes.length === 1 ? "" : "s"}.` : "Saved: Data Not Collected.", warnings };
}

/** Any member: upload the Data safety CSV exported from Play Console. Read here, never sent to Google. */
export async function uploadDataSafety(_: StoreState, form: FormData): Promise<StoreState> {
  const orgId = str(form, "orgId");
  const appId = str(form, "appId");
  if (!isId(orgId) || !isId(appId)) return { error: "Unknown app." };
  const file = await fileText(form, "csv");
  if (!file) return { error: "Choose the CSV file you exported from Play Console." };
  if ("error" in file) return { error: file.error };
  const r = parseDataSafetyCsv(file.text, file.name);
  if (!r.ok) return { error: r.error };
  const d = r.declaration;
  const error = await insertDeclaration(orgId, appId, "google_play", "csv", d, { file: file.name, shared: d.shared ?? [], ...(r.warnings.length ? { warnings: r.warnings } : {}) });
  if (error) return { error: planLimitMessage(error) ?? "Couldn't save the form. Only members of this organization can change it." };
  revalidatePath("/dashboard", "layout");
  return {
    ok: d.collectsData ? `Read ${d.dataTypes.length} data type${d.dataTypes.length === 1 ? "" : "s"} from ${file.name}.` : `Read ${file.name}: no data collected or shared.`,
    warnings: r.warnings,
  };
}
