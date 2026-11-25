import "server-only";
import { requireUser } from "./data";

export type Branding = { display_name: string; accent: string; contact: string | null; logo: string | null };
export async function getBranding(orgId: string): Promise<Branding | null> {
  const { supabase } = await requireUser();
  const { data } = await supabase.from("org_branding").select("display_name, accent, contact, logo").eq("org_id", orgId).maybeSingle();
  return (data as Branding | null) ?? null;
}
export async function getSlackAlerts(orgId: string): Promise<{ hint: string; last_sent_at: string | null; last_error: string | null } | null> {
  const { supabase } = await requireUser();
  const { data } = await supabase.from("org_alerts").select("hint, last_sent_at, last_error").eq("org_id", orgId).maybeSingle();
  return data as { hint: string; last_sent_at: string | null; last_error: string | null } | null;
}
