"use server";

import { revalidatePath } from "next/cache";
import { getOrg } from "./data";
import { planLimitMessage } from "./plans";
import { createClient } from "./supabase/server";
import { credentialsKey, encryptSecret, hasCredentialsKey } from "./store/crypto";
import { isSlackWebhook, postSlack } from "./alerts/slack";

export type PlanState = { error?: string; ok?: string } | undefined;
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

/** Agency: save a Slack incoming webhook. A test message proves it works before it's stored (encrypted). */
export async function saveSlack(_: PlanState, form: FormData): Promise<PlanState> {
  const org = await getOrg(str(form, "org"));
  const url = str(form, "url");
  if (org.role === "member") return { error: "Only owners and admins can set up alerts." };
  if (!isSlackWebhook(url)) return { error: "Paste a Slack webhook address. It starts with https://hooks.slack.com/services/" };
  if (!hasCredentialsKey()) return { error: "This server isn't set up to store webhooks yet." };
  const supabase = await createClient();
  const { data: ent } = await supabase.rpc("org_entitlements", { p_org: org.id });
  if (!(ent as { slackAlerts?: boolean } | null)?.slackAlerts) return { error: "Slack deadline alerts are part of the Agency plan." };
  const problem = await postSlack(fetch, url, { text: `Okayed is connected. Store deadlines for ${org.name.replace(/[<>&]/g, "")} will show up here.` });
  if (problem) return { error: problem };
  const { error } = await supabase.rpc("save_slack_alerts", { p_org: org.id, p_hint: `hooks.slack.com/…${url.slice(-4)}`, p_ciphertext: encryptSecret(url, org.id, credentialsKey()) });
  if (error) return { error: planLimitMessage(error) ?? "Could not save the webhook." };
  revalidatePath("/dashboard", "layout");
  return { ok: "Saved. A test message is in your Slack channel." };
}

export async function removeSlack(form: FormData) {
  const org = await getOrg(str(form, "org"));
  const supabase = await createClient();
  await supabase.from("org_alerts").delete().eq("org_id", org.id);
  revalidatePath("/dashboard", "layout");
}

const MAX_LOGO = 200 * 1024;
const MAGIC: [string, (b: Buffer) => boolean][] = [
  ["png", (b) => b.subarray(0, 8).toString("hex") === "89504e470d0a1a0a"],
  ["jpeg", (b) => b.subarray(0, 3).toString("hex") === "ffd8ff"],
  ["webp", (b) => b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP"],
];

/** Agency: the name, color, contact line and logo on client reports. */
export async function saveBranding(_: PlanState, form: FormData): Promise<PlanState> {
  const org = await getOrg(str(form, "org"));
  const name = str(form, "name");
  const accent = str(form, "accent").toLowerCase();
  if (!name || name.length > 80) return { error: "Enter the name to show on reports (up to 80 characters)." };
  if (!/^#[0-9a-f]{6}$/.test(accent)) return { error: "Choose a color." };
  let logo: string | null = null;
  const file = form.get("logo");
  if (file instanceof File && file.size > 0) {
    if (file.size > MAX_LOGO) return { error: "The logo must be smaller than 200 KB." };
    const buf = Buffer.from(await file.arrayBuffer());
    const type = MAGIC.find(([, is]) => is(buf))?.[0];
    if (!type) return { error: "Use a PNG, JPEG or WebP logo." };
    logo = `data:image/${type};base64,${buf.toString("base64")}`;
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_branding", { p_org: org.id, p_name: name, p_accent: accent, p_contact: str(form, "contact").slice(0, 120), p_logo: logo, p_keep_logo: !logo && form.get("removeLogo") !== "on" });
  if (error) return { error: planLimitMessage(error) ?? (error.code === "42501" ? error.message : "Could not save the branding.") };
  revalidatePath("/dashboard", "layout");
  return { ok: "Saved. New and existing client reports use it." };
}

export async function changeRole(_: PlanState, form: FormData): Promise<PlanState> {
  const org = await getOrg(str(form, "org"));
  const role = str(form, "role");
  if (!["owner", "admin", "member"].includes(role)) return { error: "Choose a role." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("members").update({ role }).eq("org_id", org.id).eq("user_id", str(form, "userId")).select("user_id");
  if (error || !data?.length) return { error: error?.code === "P0001" ? error.message : "You can't change that person's role." };
  revalidatePath("/dashboard", "layout");
  return { ok: "Role changed." };
}

export async function removeMember(_: PlanState, form: FormData): Promise<PlanState> {
  const org = await getOrg(str(form, "org"));
  const supabase = await createClient();
  const { data, error } = await supabase.from("members").delete().eq("org_id", org.id).eq("user_id", str(form, "userId")).select("user_id");
  if (error || !data?.length) return { error: error?.code === "P0001" ? error.message : "You can't remove that person." };
  revalidatePath("/dashboard", "layout");
  return { ok: "Removed." };
}

/** Owners and admins: remove an app (its scans go with it), e.g. to get back under a plan's limit. */
export async function removeApp(_: PlanState, form: FormData): Promise<PlanState> {
  const org = await getOrg(str(form, "org"));
  const supabase = await createClient();
  const { data: app } = await supabase.from("apps").select("id, bundle_id").eq("org_id", org.id).eq("id", str(form, "appId")).maybeSingle();
  if (!app) return { error: "App not found." };
  if (str(form, "confirm") !== app.bundle_id) return { error: `Type ${app.bundle_id} to confirm.` };
  const { data } = await supabase.from("apps").delete().eq("id", app.id).select("id");
  if (!data?.length) return { error: "Only owners and admins can remove apps." };
  revalidatePath("/dashboard", "layout");
  return { ok: "App removed." };
}
