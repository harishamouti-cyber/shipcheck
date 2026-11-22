"use client";

import { useActionState, useEffect, useState } from "react";
import Link from "next/link";
import { CircleCheck, CircleX, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label, Select } from "@/components/ui/input";
import { reportOutcome, type ActionState } from "@/lib/learning/actions";
import { cn } from "@/lib/utils";

type Existing = { outcome: "rejected" | "approved"; flagged: boolean; flag_basis: string } | null;

const RESULT = {
  approved: { true: "Approved, even though this scan showed blockers.", false: "Approved. This scan agreed." },
  rejected: { true: "Rejected. ShipCheck had flagged the reason in this scan.", false: "Rejected. This scan didn't flag the reason (a miss)." },
} as const;

/** "I got approved / I got rejected" for one scan. ShipCheck works out whether it had flagged it. */
export function OutcomeForm({
  scanId,
  slug,
  existing,
  rejections,
  hasFindings,
}: {
  scanId: string;
  slug: string;
  existing: Existing;
  rejections: { id: string; label: string }[];
  hasFindings: boolean;
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(reportOutcome, undefined);
  const [outcome, setOutcome] = useState<"rejected" | "approved" | "">("");
  const [rejectionId, setRejectionId] = useState("");
  const [editing, setEditing] = useState(!existing);
  // After a successful save, show the recorded result (the page re-renders with it).
  useEffect(() => {
    if (state?.ok) setEditing(false);
  }, [state]);

  if (!editing && existing) {
    return (
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="flex items-center gap-2 text-[15px]">
          {existing.outcome === "approved" ? <CircleCheck className="size-5 text-green-text" /> : <CircleX className="size-5 text-red-text" />}
          {RESULT[existing.outcome][String(existing.flagged) as "true" | "false"]}
        </p>
        <button type="button" onClick={() => setEditing(true)} className="text-[13.5px] font-medium text-violet hover:underline">
          Change
        </button>
        {state?.ok && (
          <p role="status" className="basis-full text-[13.5px] text-ink-2">
            {state.ok}
          </p>
        )}
      </div>
    );
  }

  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="scanId" value={scanId} />
      <div role="radiogroup" aria-label="What did the store decide?" className="flex flex-wrap gap-2">
        {(
          [
            ["approved", "I got approved", CircleCheck],
            ["rejected", "I got rejected", CircleX],
          ] as const
        ).map(([v, label, Icon]) => (
          <label
            key={v}
            className={cn(
              "inline-flex h-10 cursor-pointer items-center gap-2 rounded-[7px] border px-4 text-[15px] font-medium has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-violet",
              outcome === v ? (v === "approved" ? "border-green bg-green-tint text-green-text" : "border-red bg-red-tint text-red-text") : "border-rule bg-sheet hover:border-ink",
            )}
          >
            <input type="radio" name="outcome" value={v} checked={outcome === v} onChange={() => setOutcome(v)} className="sr-only" />
            <Icon className="size-4" /> {label}
          </label>
        ))}
      </div>

      {outcome === "rejected" && (
        <div className="space-y-4 border-l-2 border-red pl-4">
          <div className="sm:w-96">
            <Label htmlFor="outcome-rejection">Which rejection was it?</Label>
            <Select id="outcome-rejection" name="rejectionId" value={rejectionId} onChange={(e) => setRejectionId(e.target.value)}>
              <option value="">I haven&apos;t pasted it into ShipCheck</option>
              {rejections.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </Select>
            <p className="mt-1.5 text-[13px] text-ink-3">
              Linking it lets ShipCheck check its rules against this scan itself.{" "}
              <Link href={`/dashboard/${slug}/rejections`} className="text-violet hover:underline">Paste a rejection</Link>
            </p>
          </div>
          {!rejectionId && (
            <fieldset>
              <legend className="mb-1.5 text-sm font-medium">Did this scan flag the reason?</legend>
              {!hasFindings && <p className="mb-2 text-[13px] text-ink-3">This scan had no findings, so it will be recorded as a miss.</p>}
              <div className="flex flex-wrap gap-4 text-[15px]">
                <label className="inline-flex items-center gap-2">
                  <input type="radio" name="flagged" value="yes" required disabled={!hasFindings} className="size-4 accent-[var(--color-violet)]" /> Yes, one of the findings above
                </label>
                <label className="inline-flex items-center gap-2">
                  <input type="radio" name="flagged" value="no" required defaultChecked={!hasFindings} className="size-4 accent-[var(--color-violet)]" /> No, it missed it
                </label>
              </div>
            </fieldset>
          )}
        </div>
      )}

      {state?.error && (
        <p role="alert" className="rounded-[6px] border border-red bg-red-tint px-3 py-2 text-[14px] text-red-text">
          {state.error}
        </p>
      )}
      <div className="flex items-center gap-3">
        <Button type="submit" variant="ink" disabled={pending || !outcome}>
          {pending && <Loader2 className="animate-spin" />} Save result
        </Button>
        {existing && (
          <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}
