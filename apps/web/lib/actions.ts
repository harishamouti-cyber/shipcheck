"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { appUrl } from "./env";
import { safeNext } from "./safe-next";
import { planLimitMessage } from "./plans";
import { createClient } from "./supabase/server";
import { generateToken } from "./tokens";

export type FormState = { error?: string; ok?: string; token?: string } | undefined;

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

export async function signIn(_: FormState, form: FormData): Promise<FormState> {
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email: str(form, "email"), password: String(form.get("password") ?? "") });
  if (error) return { error: error.message === "Email not confirmed" ? "Confirm your email first: check your inbox for the link." : "Wrong email or password." };
  redirect(safeNext(str(form, "next")));
}

export async function signUp(_: FormState, form: FormData): Promise<FormState> {
  const email = str(form, "email");
  const password = String(form.get("password") ?? "");
  if (password.length < 8) return { error: "Use at least 8 characters for your password." };
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { emailRedirectTo: `${appUrl()}/auth/confirm?next=/dashboard` },
  });
  if (error) {
    if (!error.status || error.status >= 500 || /fetch failed/i.test(error.message))
      return { error: "We couldn't reach Okayed's servers. Check your connection and try again." };
    return { error: error.message || "Sign-up didn't go through. Try again." };
  }
  if (data.session) redirect("/dashboard");
  return { ok: `We sent a confirmation link to ${email}. Open it to finish signing up.` };
}

export async function createOrganization(_: FormState, form: FormData): Promise<FormState> {
  const name = str(form, "name");
  const slug = (str(form, "slug") || name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  if (!name) return { error: "Give your organization a name." };
  if (slug.length < 1) return { error: "Choose a URL name using letters and numbers." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("create_organization", { p_name: name, p_slug: slug });
  if (error) return { error: planLimitMessage(error) ?? (error.code === "23505" ? `The URL name "${slug}" is taken. Try another.` : "Could not create the organization.") };
  redirect(`/dashboard/${slug}`);
}

export async function createApiToken(_: FormState, form: FormData): Promise<FormState> {
  const orgId = str(form, "orgId");
  const name = str(form, "name") || "CI token";
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: "Sign in first." };
  const t = generateToken();
  const { error } = await supabase.from("api_tokens").insert({ org_id: orgId, name, token_hash: t.hash, token_prefix: t.prefix, created_by: auth.user.id });
  if (error) return { error: "Only owners and admins can create tokens." };
  revalidatePath("/dashboard", "layout");
  return { token: t.token, ok: name };
}

export async function revokeApiToken(form: FormData) {
  const supabase = await createClient();
  await supabase.from("api_tokens").update({ revoked_at: new Date().toISOString() }).eq("id", str(form, "id"));
  revalidatePath("/dashboard", "layout");
}

export async function addMember(_: FormState, form: FormData): Promise<FormState> {
  const supabase = await createClient();
  const role = str(form, "role");
  const { error } = await supabase.rpc("add_member", {
    p_org: str(form, "orgId"),
    p_email: str(form, "email"),
    p_role: ["owner", "admin", "member"].includes(role) ? role : "member",
  });
  if (error) return { error: error.message };
  revalidatePath("/dashboard", "layout");
  return { ok: "Added." };
}

export async function createApp(_: FormState, form: FormData): Promise<FormState> {
  const orgId = str(form, "orgId");
  const name = str(form, "name");
  const platform = str(form, "platform");
  const bundleId = str(form, "bundleId");
  if (!name) return { error: "Give the app a name." };
  if (!["ios", "macos", "android"].includes(platform)) return { error: "Choose iOS, macOS or Android." };
  if (!/^[A-Za-z0-9._-]{3,255}$/.test(bundleId)) return { error: "Enter the bundle ID or application ID, e.g. com.acme.app." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("apps").insert({ org_id: orgId, name, platform, bundle_id: bundleId }).select("id").single();
  if (error) return { error: planLimitMessage(error) ?? (error.code === "23505" ? "This organization already has an app with that ID." : "Could not add the app.") };
  const slug = str(form, "orgSlug");
  redirect(`/dashboard/${slug}/apps/${data.id}`);
}
