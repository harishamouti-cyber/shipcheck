"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { BUILTIN_RULES } from "@shipcheck/core";
import { redact } from "../ai/rejection";
import { createClient } from "../supabase/server";
import { parseGuidelines, parseSpec, type SpecInput } from "./review";

export type ActionState = { error?: string; ok?: string } | undefined;

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const KNOWN_RULES = new Set(BUILTIN_RULES.map((r) => r.id));

/** Admin: save edits, approve (optionally with a rule spec) or reject a rejection draft. */
export async function reviewRejection(_: ActionState, form: FormData): Promise<ActionState> {
  const id = str(form, "id");
  const decision = str(form, "decision");
  const status = decision === "approve" ? "approved" : decision === "reject" ? "rejected" : "draft";
  if (!/^[0-9a-f-]{36}$/.test(id)) return { error: "Unknown rejection." };

  const summary = redact(str(form, "summary"));
  if (summary.length < 10) return { error: "Write a summary of at least a sentence." };
  const guidelines = parseGuidelines(str(form, "guidelines"));
  if (!guidelines.ok) return { error: guidelines.error };
  // Only rules that exist in packages/core can be linked.
  const linked = [...new Set(form.getAll("rule").map(String))].filter((r) => KNOWN_RULES.has(r));

  let spec: SpecInput | null = null;
  if (status === "approved" && form.get("needsSpec") === "on") {
    const parsed = parseSpec(form, KNOWN_RULES);
    if (!parsed.ok) return { error: parsed.error };
    spec = parsed.value;
  }
  if (status === "approved" && linked.length === 0 && !spec) {
    return { error: "No existing rule is linked, so approving needs a rule spec. Tick “Needs a new rule” and fill it in." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_review_rejection", {
    p_id: id,
    p_status: status,
    p_summary: summary.slice(0, 4000),
    p_root_cause: redact(str(form, "root_cause")).slice(0, 4000),
    p_triggered_by: redact(str(form, "triggered_by")).slice(0, 4000),
    p_fix: redact(str(form, "fix")).slice(0, 4000),
    p_guidelines: guidelines.value,
    p_linked_rule_ids: linked,
    p_note: str(form, "note").slice(0, 2000),
    p_spec: spec,
  });
  if (error) {
    if (error.code === "42501") return { error: "Only ShipCheck staff can review rejections." };
    if (error.code === "23505") return { error: "Another spec already uses that rule ID. Pick a new one." };
    if (error.code === "23514" || error.code === "22023") return { error: `Check the fields: ${error.message}` };
    return { error: "Couldn't save the review. Try again." };
  }
  revalidatePath("/admin", "layout");
  if (status === "draft") return { ok: "Saved. It stays in the queue." };
  redirect(`/admin?done=${status}`);
}

/** Member: tell ShipCheck what the store decided for a scan. */
export async function reportOutcome(_: ActionState, form: FormData): Promise<ActionState> {
  const scanId = str(form, "scanId");
  const outcome = str(form, "outcome");
  const rejectionId = str(form, "rejectionId");
  const flagged = str(form, "flagged");
  if (!/^[0-9a-f-]{36}$/.test(scanId) || !["rejected", "approved"].includes(outcome)) return { error: "Choose approved or rejected." };
  if (rejectionId && !/^[0-9a-f-]{36}$/.test(rejectionId)) return { error: "Unknown rejection." };
  if (outcome === "rejected" && !rejectionId && !["yes", "no"].includes(flagged)) {
    return { error: "Tell us whether this scan flagged the reason, or link the rejection you saved." };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("report_scan_outcome", {
    p_scan: scanId,
    p_outcome: outcome,
    p_rejection: outcome === "rejected" && rejectionId ? rejectionId : null,
    p_flagged: outcome === "rejected" && !rejectionId ? flagged === "yes" : null,
  });
  if (error) return { error: error.code === "42501" ? "You can only report results for your own organization's scans." : "Couldn't save that. Try again." };
  revalidatePath("/dashboard", "layout");
  const r = data as { outcome: string; flagged: boolean };
  return {
    ok:
      r.outcome === "rejected" && !r.flagged
        ? "Saved. Paste the rejection on the Rejections page so the rules team can add a check for it."
        : "Saved. Thanks for telling us.",
  };
}
