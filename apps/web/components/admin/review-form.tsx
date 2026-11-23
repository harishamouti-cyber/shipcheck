"use client";

import { useActionState, useState } from "react";
import { Check, Loader2, Save, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/input";
import { SeverityMark } from "@/components/proof/marks";
import { reviewRejection, type ActionState } from "@/lib/learning/actions";
import { cn } from "@/lib/utils";

type RuleOption = { id: string; title: string; platform: string; severity: "blocker" | "warning" | "info"; seen: number; suggested: boolean };
type Item = {
  id: string;
  platform: string;
  summary: string;
  root_cause: string | null;
  triggered_by: string | null;
  fix: string | null;
  guidelines: string[];
  store_codes: string[];
  linked_rule_ids: string[];
  review_note: string | null;
  source_url: string | null;
};

const textarea =
  "w-full rounded-[7px] border border-rule bg-sheet px-3 py-2.5 text-[14.5px] leading-relaxed text-ink placeholder:text-ink-3 hover:border-ink-3 focus:border-violet focus:shadow-[0_0_0_3px_rgba(91,63,217,.15)] focus:outline-none";

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && <p className="mt-1.5 text-[13px] text-ink-3">{hint}</p>}
    </div>
  );
}

export function ReviewForm({ item, rules, hasSpec }: { item: Item; rules: RuleOption[]; hasSpec: boolean }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(reviewRejection, undefined);
  const [linked, setLinked] = useState<string[]>(item.linked_rule_ids);
  const [needsSpec, setNeedsSpec] = useState(item.linked_rule_ids.length === 0 && !hasSpec);
  const [showAll, setShowAll] = useState(false);
  const visible = showAll ? rules : rules.filter((r) => r.suggested || linked.includes(r.id));
  const specPlatform = item.platform === "unknown" ? "all" : item.platform;

  return (
    <form action={action} className="space-y-8">
      <input type="hidden" name="id" value={item.id} />

      <fieldset className="space-y-4">
        <legend className="text-[18px] font-bold">Summary</legend>
        <p className="-mt-2 text-[13.5px] text-ink-2">Our own words only, no names, apps or IDs. Personal details are stripped again when you save.</p>
        <Field id="summary" label="What happened">
          <textarea id="summary" name="summary" rows={3} required minLength={10} maxLength={4000} defaultValue={item.summary} className={textarea} />
        </Field>
        <div className="grid gap-4 md:grid-cols-3">
          <Field id="root_cause" label="What the reviewer objected to">
            <textarea id="root_cause" name="root_cause" rows={4} maxLength={4000} defaultValue={item.root_cause ?? ""} className={textarea} />
          </Field>
          <Field id="triggered_by" label="What caused it">
            <textarea id="triggered_by" name="triggered_by" rows={4} maxLength={4000} defaultValue={item.triggered_by ?? ""} className={textarea} />
          </Field>
          <Field id="fix" label="The fix">
            <textarea id="fix" name="fix" rows={4} maxLength={4000} defaultValue={item.fix ?? ""} className={textarea} />
          </Field>
        </div>
        <div className="sm:w-80">
          <Field id="guidelines" label="Guideline numbers" hint="Comma-separated, e.g. 5.1.1, 2.3.10">
            <Input id="guidelines" name="guidelines" defaultValue={item.guidelines.join(", ")} className="font-mono text-[14px]" />
          </Field>
        </div>
      </fieldset>

      <fieldset>
        <legend className="text-[18px] font-bold">Linked rules</legend>
        <p className="mt-1 text-[13.5px] text-ink-2">
          Tick every built-in rule that would have caught this. Each link adds one to that rule&apos;s &ldquo;times seen&rdquo;.
        </p>
        <ul className="mt-3 divide-y divide-rule overflow-hidden rounded-[6px] border border-rule bg-sheet">
          {visible.map((r) => {
            const on = linked.includes(r.id);
            return (
              <li key={r.id}>
                <label className={cn("flex cursor-pointer items-start gap-3 px-4 py-3 hover:bg-paper", on && "bg-paper")}>
                  <input
                    type="checkbox"
                    name="rule"
                    value={r.id}
                    checked={on}
                    onChange={(e) => setLinked((l) => (e.target.checked ? [...l, r.id] : l.filter((x) => x !== r.id)))}
                    className="mt-1 size-4 accent-[var(--color-violet)]"
                  />
                  <SeverityMark severity={r.severity} className="mt-0.5" />
                  <span className="min-w-0 flex-1">
                    <span className="font-mono text-[12.5px] font-semibold">{r.id}</span>
                    <span className="block text-[14.5px] text-ink">{r.title}</span>
                  </span>
                  <span className="shrink-0 text-right font-mono text-[12px] text-ink-3 tabular">
                    {r.suggested && <span className="mr-2 rounded-[4px] bg-violet px-1.5 py-px text-[10.5px] text-white">MATCH</span>}
                    seen {r.seen}
                  </span>
                </label>
              </li>
            );
          })}
          {visible.length === 0 && <li className="px-4 py-4 text-[14px] text-ink-2">No rule matched by code. Show all rules to link one by hand.</li>}
        </ul>
        <button type="button" onClick={() => setShowAll((s) => !s)} className="mt-2 text-[13.5px] font-medium text-violet hover:underline">
          {showAll ? "Show only matching and linked rules" : `Show all ${rules.length} rules`}
        </button>
      </fieldset>

      <fieldset className="rounded-[6px] border border-rule bg-sheet p-5">
        <label className="flex cursor-pointer items-start gap-3">
          <input type="checkbox" name="needsSpec" checked={needsSpec} onChange={(e) => setNeedsSpec(e.target.checked)} className="mt-1 size-4 accent-[var(--color-violet)]" />
          <span>
            <span className="block text-[16px] font-bold">Needs a new rule</span>
            <span className="block text-[13.5px] text-ink-2">
              On approval, store a rule spec. A developer then writes the code check and a fixture in packages/core.
              {linked.length === 0 && " Required when no rule is linked."}
            </span>
          </span>
        </label>
        {needsSpec && (
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <Field id="spec_title" label="Rule title">
              <Input id="spec_title" name="spec_title" maxLength={200} placeholder="Camera purpose string names no feature" />
            </Field>
            <Field id="spec_rule_id" label="Proposed rule ID (optional)" hint="e.g. IOS-PERM-004">
              <Input id="spec_rule_id" name="spec_rule_id" maxLength={40} className="font-mono text-[14px] uppercase" />
            </Field>
            <Field id="spec_platform" label="Runs on">
              <Select id="spec_platform" name="spec_platform" defaultValue={specPlatform}>
                <option value="ios">iOS</option>
                <option value="macos">macOS</option>
                <option value="apple">iOS and macOS</option>
                <option value="android">Android</option>
                <option value="all">All platforms</option>
              </Select>
            </Field>
            <Field id="spec_severity" label="Severity">
              <Select id="spec_severity" name="spec_severity" defaultValue="warning">
                <option value="blocker">Blocker: the store will reject it</option>
                <option value="warning">Warning: likely to draw a rejection</option>
                <option value="info">Info</option>
              </Select>
            </Field>
            <div className="sm:col-span-2">
              <Field id="spec_detection" label="What the code check should look for" hint="Files, keys or code patterns, and when it should not fire.">
                <textarea id="spec_detection" name="spec_detection" rows={4} maxLength={4000} className={textarea} />
              </Field>
            </div>
            <Field id="spec_guideline" label="Guideline">
              <Input id="spec_guideline" name="spec_guideline" maxLength={200} defaultValue={item.guidelines.length ? `Apple ${item.guidelines.join(", ")}` : ""} />
            </Field>
            <Field id="spec_store_codes" label="Store codes">
              <Input id="spec_store_codes" name="spec_store_codes" defaultValue={item.store_codes.join(", ")} className="font-mono text-[14px]" />
            </Field>
            <Field id="spec_source_url" label="Official source link" hint="The store's own documentation, https only.">
              <Input id="spec_source_url" name="spec_source_url" type="url" maxLength={2000} placeholder="https://developer.apple.com/…" />
            </Field>
            <Field id="spec_fix" label="Fix shown to users" hint="Leave empty to use the fix above.">
              <Input id="spec_fix" name="spec_fix" maxLength={4000} />
            </Field>
          </div>
        )}
      </fieldset>

      <div className="max-w-xl">
        <Field id="note" label="Review note (staff only)">
          <Input id="note" name="note" maxLength={2000} defaultValue={item.review_note ?? ""} placeholder="Why you approved or rejected it" />
        </Field>
      </div>

      {state?.error && (
        <p role="alert" className="rounded-[6px] border border-red bg-red-tint px-3 py-2 text-[14px] text-red-text">
          {state.error}
        </p>
      )}
      {state?.ok && (
        <p role="status" className="rounded-[6px] border border-green bg-green-tint px-3 py-2 text-[14px] text-green-text">
          {state.ok}
        </p>
      )}

      <div className="sticky bottom-0 -mx-4 flex flex-wrap items-center gap-3 border-t border-rule bg-paper/95 px-4 py-4 backdrop-blur-sm sm:mx-0 sm:rounded-[6px] sm:border sm:px-5">
        <Button type="submit" name="decision" value="approve" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : <Check />} Approve
        </Button>
        <Button type="submit" name="decision" value="reject" variant="danger" disabled={pending}>
          <X /> Reject
        </Button>
        <Button type="submit" name="decision" value="save" variant="ghost" disabled={pending}>
          <Save /> Save without deciding
        </Button>
      </div>
    </form>
  );
}
