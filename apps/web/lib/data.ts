import "server-only";
import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { getUser } from "./supabase/server";

/** All reads go through the user's own session, so Row Level Security decides what comes back. */

export type Role = "owner" | "admin" | "member";
export type Verdict = "GREEN" | "YELLOW" | "RED";
export type Severity = "blocker" | "warning" | "info";

export type Org = { id: string; name: string; slug: string; plan: string; role: Role };
export type AppRow = { id: string; name: string; bundle_id: string; platform: "ios" | "macos" | "android"; created_at: string };
export type ScanRow = {
  id: string;
  app_id: string;
  source: "cli" | "action" | "web";
  commit_sha: string | null;
  branch: string | null;
  repo: string | null;
  pr_number: number | null;
  input_kind: string | null;
  framework: string | null;
  module: string | null;
  app_version: string | null;
  tool_version: string | null;
  score: number;
  verdict: Verdict;
  blocker_count: number;
  warning_count: number;
  info_count: number;
  not_audited: string[];
  scanned_at: string;
  created_at: string;
  /** macOS only: "app-store" or "direct" (outside the store), from the stored report. */
  distribution?: string | null;
};
export type FindingRow = {
  id: number;
  rule_id: string;
  severity: Severity;
  confidence: "certain" | "likely";
  message: string;
  file: string | null;
  line: number | null;
  evidence: { file?: string; line?: number; detail?: string }[];
  title: string | null;
  guideline: string | null;
  fix: string | null;
  source_url: string | null;
  store_codes: string[];
};

const SCAN_COLS =
  "id, app_id, source, commit_sha, branch, repo, pr_number, input_kind, framework, module, app_version, tool_version, score, verdict, blocker_count, warning_count, info_count, not_audited, scanned_at, created_at, distribution:report->facts->>distribution";

export async function requireUser() {
  const { supabase, user } = await getUser();
  if (!user) redirect("/login");
  return { supabase, user };
}

export const listOrgs = cache(async (): Promise<Org[]> => {
  const { supabase, user } = await requireUser();
  const { data } = await supabase
    .from("members")
    .select("role, organizations!inner(id, name, slug, plan)")
    .eq("user_id", user.id)
    .order("created_at");
  return (data ?? []).map((m) => {
    const o = m.organizations as unknown as Omit<Org, "role">;
    return { ...o, role: m.role as Role };
  });
});

export async function getOrg(slug: string): Promise<Org> {
  const orgs = await listOrgs();
  const org = orgs.find((o) => o.slug === slug);
  if (!org) notFound();
  return org;
}

export type AppWithLatest = AppRow & { latest: ScanRow | null; scanCount: number };

export async function listApps(orgId: string): Promise<AppWithLatest[]> {
  const { supabase } = await requireUser();
  const [{ data: apps }, { data: scans }] = await Promise.all([
    supabase.from("apps").select("id, name, bundle_id, platform, created_at").eq("org_id", orgId).order("name"),
    supabase.from("scans").select(SCAN_COLS).eq("org_id", orgId).order("created_at", { ascending: false }).limit(500),
  ]);
  return (apps ?? []).map((a) => {
    const mine = (scans ?? []).filter((s) => s.app_id === a.id) as ScanRow[];
    return { ...(a as AppRow), latest: mine[0] ?? null, scanCount: mine.length };
  });
}

export async function getApp(orgId: string, appId: string) {
  const { supabase } = await requireUser();
  if (!/^[0-9a-f-]{36}$/.test(appId)) notFound();
  const { data: app } = await supabase.from("apps").select("id, name, bundle_id, platform, created_at").eq("org_id", orgId).eq("id", appId).maybeSingle();
  if (!app) notFound();
  const { data: scans } = await supabase.from("scans").select(SCAN_COLS).eq("app_id", appId).order("created_at", { ascending: false }).limit(100);
  return { app: app as AppRow, scans: (scans ?? []) as ScanRow[] };
}

export async function getScan(orgId: string, scanId: string) {
  const { supabase } = await requireUser();
  if (!/^[0-9a-f-]{36}$/.test(scanId)) notFound();
  const { data: scan } = await supabase.from("scans").select(SCAN_COLS).eq("org_id", orgId).eq("id", scanId).maybeSingle();
  if (!scan) notFound();
  const [{ data: app }, { data: findings }, { data: previous }] = await Promise.all([
    supabase.from("apps").select("id, name, bundle_id, platform, created_at").eq("id", scan.app_id).single(),
    supabase
      .from("findings")
      .select("id, rule_id, severity, confidence, message, file, line, evidence, title, guideline, fix, source_url, store_codes")
      .eq("scan_id", scanId)
      .order("id"),
    supabase.from("scans").select("id, score").eq("app_id", scan.app_id).lt("created_at", scan.created_at).order("created_at", { ascending: false }).limit(1),
  ]);
  return { scan: scan as ScanRow, app: app as AppRow, findings: (findings ?? []) as FindingRow[], previousScore: previous?.[0]?.score ?? null };
}

/** Resolve a bare scan id (from CLI output) to its dashboard URL. */
export async function scanPath(scanId: string): Promise<string | null> {
  const { supabase } = await requireUser();
  if (!/^[0-9a-f-]{36}$/.test(scanId)) return null;
  const { data: scan } = await supabase.from("scans").select("id, org_id").eq("id", scanId).maybeSingle();
  if (!scan) return null;
  const { data: org } = await supabase.from("organizations").select("slug").eq("id", scan.org_id).maybeSingle();
  return org ? `/dashboard/${org.slug}/scans/${scan.id}` : null;
}

export type TokenRow = { id: string; name: string; token_prefix: string; created_at: string; last_used_at: string | null; revoked_at: string | null };
export type MemberRow = { user_id: string; email: string; role: Role; created_at: string };

export async function getSettings(orgId: string) {
  const { supabase } = await requireUser();
  const [{ data: tokens }, { data: members }] = await Promise.all([
    supabase.from("api_tokens").select("id, name, token_prefix, created_at, last_used_at, revoked_at").eq("org_id", orgId).order("created_at", { ascending: false }),
    supabase.rpc("list_members", { p_org: orgId }),
  ]);
  return { tokens: (tokens ?? []) as TokenRow[], members: (members ?? []) as MemberRow[] };
}

/** Only render links that are plain https URLs (uploaded reports are untrusted input). */
export function safeHttpsUrl(u: string | null | undefined): string | null {
  if (!u) return null;
  try {
    const url = new URL(u);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export type RejectionRow = {
  id: string;
  app_id: string | null;
  platform: "ios" | "macos" | "android" | "unknown";
  guidelines: string[];
  store_codes: string[];
  summary: string;
  root_cause: string | null;
  triggered_by: string | null;
  fix: string | null;
  linked_rule_ids: string[];
  status: string;
  reply_draft: string | null;
  created_at: string;
};
const REJECTION_COLS = "id, app_id, platform, guidelines, store_codes, summary, root_cause, triggered_by, fix, linked_rule_ids, status, reply_draft, created_at";

export async function listRejections(orgId: string): Promise<RejectionRow[]> {
  const { supabase } = await requireUser();
  const { data } = await supabase.from("rejections").select(REJECTION_COLS).eq("org_id", orgId).order("created_at", { ascending: false }).limit(100);
  return (data ?? []) as RejectionRow[];
}

export async function getRejection(orgId: string, id: string): Promise<RejectionRow> {
  const { supabase } = await requireUser();
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const { data } = await supabase.from("rejections").select(REJECTION_COLS).eq("org_id", orgId).eq("id", id).maybeSingle();
  if (!data) notFound();
  return data as RejectionRow;
}

export async function getAiQuota(orgId: string) {
  const { supabase } = await requireUser();
  const { data } = await supabase.rpc("ai_quota", { p_org: orgId });
  return data as { plan: string; limit: number | null; used: number; remaining: number | null } | null;
}
