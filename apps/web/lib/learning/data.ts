import "server-only";
import { cache } from "react";
import { notFound } from "next/navigation";
import { requireUser, type RejectionRow } from "../data";

/** Reads for Phase 5. Everything goes through the user's session, so RLS and the SQL checks decide. */

export const isPlatformAdmin = cache(async (): Promise<boolean> => {
  const { supabase } = await requireUser();
  const { data } = await supabase.rpc("is_platform_admin");
  return data === true;
});

/** Admin pages 404 for everyone else, so they don't even confirm the page exists. */
export async function requireAdmin() {
  const ctx = await requireUser();
  if (!(await isPlatformAdmin())) notFound();
  return ctx;
}

export type QueueStatus = "draft" | "approved" | "rejected";
export type QueueRow = RejectionRow & {
  source: "user" | "public";
  source_url: string | null;
  review_note: string | null;
  reviewed_at: string | null;
};
const QUEUE_COLS =
  "id, app_id, platform, guidelines, store_codes, summary, root_cause, triggered_by, fix, linked_rule_ids, status, reply_draft, created_at, source, source_url, review_note, reviewed_at";

export async function listQueue(status: QueueStatus, source?: "user" | "public"): Promise<QueueRow[]> {
  const { supabase } = await requireAdmin();
  let q = supabase.from("rejections").select(QUEUE_COLS).eq("status", status);
  if (source) q = q.eq("source", source);
  const { data } = await q.order("created_at", { ascending: status === "draft" }).limit(200);
  return (data ?? []) as QueueRow[];
}

export async function queueCounts(): Promise<Record<QueueStatus, number>> {
  const { supabase } = await requireAdmin();
  const statuses: QueueStatus[] = ["draft", "approved", "rejected"];
  const counts = await Promise.all(
    statuses.map((s) => supabase.from("rejections").select("id", { count: "exact", head: true }).eq("status", s)),
  );
  return Object.fromEntries(statuses.map((s, i) => [s, counts[i]!.count ?? 0])) as Record<QueueStatus, number>;
}

export async function getQueueItem(id: string): Promise<QueueRow> {
  const { supabase } = await requireAdmin();
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const { data } = await supabase.from("rejections").select(QUEUE_COLS).eq("id", id).maybeSingle();
  if (!data) notFound();
  return data as QueueRow;
}

export type RuleSpecRow = {
  id: string;
  proposed_rule_id: string | null;
  platform: string;
  title: string;
  guideline: string | null;
  store_codes: string[];
  severity: "blocker" | "warning" | "info";
  detection: string;
  fix: string | null;
  source_url: string | null;
  status: "spec" | "implemented" | "dropped";
  from_rejection_id: string | null;
  created_at: string;
};

export async function listRuleSpecs(fromRejection?: string): Promise<RuleSpecRow[]> {
  const { supabase } = await requireAdmin();
  let q = supabase.from("rule_specs").select("*");
  if (fromRejection) q = q.eq("from_rejection_id", fromRejection);
  const { data } = await q.order("created_at", { ascending: false }).limit(200);
  return (data ?? []) as RuleSpecRow[];
}

export type SeenCount = { rule_id: string; times_seen: number; last_seen: string | null };

/** Times each rule was linked from a real rejection (counts only, all organizations). */
export async function ruleSeenCounts(): Promise<Map<string, SeenCount>> {
  const { supabase } = await requireUser();
  const { data } = await supabase.rpc("rule_seen_counts");
  return new Map(((data ?? []) as SeenCount[]).map((r) => [r.rule_id, { ...r, times_seen: Number(r.times_seen) }]));
}

export type Accuracy = { caught: number; rejections: number; approvals: number; approvedWithBlockers: number };

export async function accuracyStats(window = 50): Promise<Accuracy | null> {
  const { supabase } = await requireUser();
  const { data } = await supabase.rpc("accuracy_stats", { p_window: window });
  return (data as Accuracy | null) ?? null;
}

export type OutcomeRow = { outcome: "rejected" | "approved"; flagged: boolean; flag_basis: "linked_rules" | "reported" | "blockers"; rejection_id: string | null; updated_at: string };

export async function getScanOutcome(scanId: string): Promise<OutcomeRow | null> {
  const { supabase } = await requireUser();
  const { data } = await supabase.from("scan_outcomes").select("outcome, flagged, flag_basis, rejection_id, updated_at").eq("scan_id", scanId).maybeSingle();
  return (data as OutcomeRow | null) ?? null;
}
