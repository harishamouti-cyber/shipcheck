import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CircleCheck, Globe, Inbox, Plus } from "lucide-react";
import { listQueue, queueCounts, type QueueStatus } from "@/lib/learning/data";
import { PLATFORM_LABEL, timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: { absolute: "Review queue · ShipCheck admin" } };

const TABS: { status: QueueStatus; label: string }[] = [
  { status: "draft", label: "To review" },
  { status: "approved", label: "Approved" },
  { status: "rejected", label: "Rejected" },
];

const DONE = { approved: "Approved. It now counts toward the linked rules.", rejected: "Rejected. It no longer counts toward any rule." } as const;

export default async function AdminQueuePage({ searchParams }: { searchParams: Promise<{ status?: string; source?: string; done?: string }> }) {
  const sp = await searchParams;
  const status: QueueStatus = sp.status === "approved" || sp.status === "rejected" ? sp.status : "draft";
  const source = sp.source === "user" || sp.source === "public" ? sp.source : undefined;
  const [rows, counts] = await Promise.all([listQueue(status, source), queueCounts()]);
  const href = (s: QueueStatus, src?: string) => `/admin?status=${s}${src ? `&source=${src}` : ""}`;

  return (
    <main className="mx-auto max-w-[1080px] px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[34px] font-extrabold leading-none tracking-[-0.03em]">Review queue</h1>
          <p className="mt-3 max-w-[62ch] text-[15.5px] text-ink-2">
            Rejections users pasted and public stories you imported. Approve the ones that are real; anything no rule covers becomes a rule spec for a developer to build.
          </p>
        </div>
        <Link href="/admin/import" className="inline-flex h-10 items-center gap-2 rounded-[7px] bg-ink px-4 text-[15px] font-medium text-white hover:bg-[#2a2e33]">
          <Plus className="size-4" /> Import a story
        </Link>
      </div>

      {sp.done && sp.done in DONE && (
        <p role="status" className="mt-6 flex items-center gap-2 rounded-[6px] border border-green bg-green-tint px-3 py-2 text-[14px] text-green-text">
          <CircleCheck className="size-4 shrink-0" /> {DONE[sp.done as keyof typeof DONE]}
        </p>
      )}

      <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-b border-rule">
        <nav className="-mb-px flex gap-1 overflow-x-auto" aria-label="Status">
          {TABS.map((t) => (
            <Link
              key={t.status}
              href={href(t.status, source)}
              aria-current={t.status === status ? "page" : undefined}
              className={cn(
                "flex items-center gap-2 whitespace-nowrap border-b-2 px-3 pb-2.5 pt-1 text-[14.5px] font-medium",
                t.status === status ? "border-ink text-ink" : "border-transparent text-ink-2 hover:text-ink",
              )}
            >
              {t.label}
              <span className={cn("rounded-[4px] px-1.5 font-mono text-[12px] tabular", t.status === "draft" && counts.draft > 0 ? "bg-red text-white" : "bg-paper-2 text-ink-2")}>
                {counts[t.status]}
              </span>
            </Link>
          ))}
        </nav>
        <div className="mb-2 flex gap-1 text-[13.5px]" role="group" aria-label="Source">
          {[
            { v: undefined, label: "All" },
            { v: "user", label: "From users" },
            { v: "public", label: "Public stories" },
          ].map((o) => (
            <Link
              key={o.label}
              href={href(status, o.v)}
              aria-current={source === o.v ? "true" : undefined}
              className={cn("rounded-[6px] px-2.5 py-1", source === o.v ? "bg-ink text-white" : "text-ink-2 hover:bg-paper-2 hover:text-ink")}
            >
              {o.label}
            </Link>
          ))}
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="mt-6 flex flex-col items-center gap-2 rounded-[6px] border border-dashed border-rule bg-sheet px-6 py-12 text-center">
          <Inbox className="size-6 text-ink-3" />
          <p className="text-[15px] font-medium">{status === "draft" ? "Nothing waiting for review." : `No ${status} items${source ? " from this source" : ""}.`}</p>
          {status === "draft" && <p className="max-w-[48ch] text-[14px] text-ink-2">New rejections land here when users paste them. You can also import a public story from a forum, blog or GitHub issue.</p>}
        </div>
      ) : (
        <ul className="mt-6 divide-y divide-rule overflow-hidden rounded-[6px] border border-rule bg-sheet">
          {rows.map((r) => (
            <li key={r.id}>
              <Link href={`/admin/rejections/${r.id}`} className="flex items-start gap-4 px-5 py-4 hover:bg-paper">
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2 font-mono text-[12px] text-ink-2">
                    {r.source === "public" ? (
                      <span className="inline-flex items-center gap-1 rounded-[4px] border border-violet px-1.5 py-px text-violet">
                        <Globe className="size-3" /> PUBLIC
                      </span>
                    ) : (
                      <span className="rounded-[4px] border border-rule px-1.5 py-px">USER</span>
                    )}
                    <span>{r.platform === "unknown" ? "Unknown store" : PLATFORM_LABEL[r.platform]}</span>
                    {r.guidelines.map((g) => (
                      <span key={g} className="rounded-[4px] bg-paper-2 px-1.5 py-0.5 text-ink">{g}</span>
                    ))}
                    {r.store_codes.map((c) => (
                      <span key={c} className="rounded-[4px] bg-ink px-1.5 py-0.5 text-white">{c}</span>
                    ))}
                    <span className="text-ink-3 sm:hidden">{timeAgo(r.created_at)}</span>
                  </span>
                  <span className="mt-1.5 line-clamp-2 block text-[14.5px] text-ink">{r.summary}</span>
                  <span className="mt-1.5 block font-mono text-[12px] text-ink-3">
                    {r.linked_rule_ids.length ? `Linked: ${r.linked_rule_ids.join(", ")}` : <span className="text-red-text">No rule covers this yet</span>}
                  </span>
                </span>
                <span className="hidden shrink-0 text-[13px] text-ink-3 sm:block">{timeAgo(r.created_at)}</span>
                <ArrowRight className="mt-0.5 size-4 shrink-0 text-ink-3" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
