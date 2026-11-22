import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight, ChevronRight, Globe } from "lucide-react";
import { BUILTIN_RULES } from "@shipcheck/core";
import { matchRules } from "@/lib/ai/rejection";
import { safeHttpsUrl } from "@/lib/data";
import { getQueueItem, listRuleSpecs, ruleSeenCounts } from "@/lib/learning/data";
import { PLATFORM_LABEL, fullDate } from "@/lib/format";
import { ReviewForm } from "@/components/admin/review-form";

export const metadata: Metadata = { title: "Review" };

const STATUS = {
  draft: "bg-amber-tint text-amber-text border-amber",
  approved: "bg-green-tint text-green-text border-green",
  rejected: "bg-paper-2 text-ink-2 border-rule",
} as const;

export default async function ReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [item, seen, specs] = await Promise.all([getQueueItem(id), ruleSeenCounts(), listRuleSpecs(id)]);
  const suggested = new Set([
    ...item.linked_rule_ids,
    ...matchRules({ platform: item.platform, guidelines: item.guidelines, storeCodes: item.store_codes }),
  ]);
  const apple = item.platform === "ios" || item.platform === "macos";
  const rules = BUILTIN_RULES.map((r) => ({
    id: r.id,
    title: r.title,
    platform: r.platform,
    severity: r.severity,
    seen: seen.get(r.id)?.times_seen ?? 0,
    suggested: suggested.has(r.id),
  })).sort((a, b) => {
    const rank = (x: (typeof a)) => (x.suggested ? 0 : item.platform === "unknown" || x.platform === item.platform || x.platform === "all" || (apple && x.platform === "apple") ? 1 : 2);
    return rank(a) - rank(b) || a.id.localeCompare(b.id);
  });
  const link = safeHttpsUrl(item.source_url);

  return (
    <main className="mx-auto max-w-[1080px] px-4 py-10 sm:px-6">
      <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-[14px] text-ink-2">
        <Link href="/admin" className="hover:text-ink">Review queue</Link>
        <ChevronRight className="size-3.5" />
        <span className="text-ink">{fullDate(item.created_at)}</span>
      </nav>

      <section className="mt-5 rounded-[6px] border border-ink bg-sheet p-5 sm:p-7">
        <div className="flex flex-wrap items-center gap-2 font-mono text-[12px]">
          <span className={`rounded-[4px] border px-1.5 py-px font-semibold uppercase ${STATUS[item.status as keyof typeof STATUS] ?? STATUS.draft}`}>{item.status}</span>
          {item.source === "public" ? (
            <span className="inline-flex items-center gap-1 rounded-[4px] border border-violet px-1.5 py-px text-violet"><Globe className="size-3" /> PUBLIC STORY</span>
          ) : (
            <span className="rounded-[4px] border border-rule px-1.5 py-px text-ink-2">PASTED BY A USER</span>
          )}
          <span className="text-ink-2">{item.platform === "unknown" ? "Unknown store" : PLATFORM_LABEL[item.platform]}</span>
          {item.store_codes.map((c) => (
            <span key={c} className="rounded-[4px] bg-ink px-1.5 py-0.5 text-white">{c}</span>
          ))}
        </div>
        <p className="mt-3 max-w-[70ch] text-[17px] leading-snug font-bold">{item.summary}</p>
        {link && (
          <a href={link} target="_blank" rel="noreferrer noopener" className="mt-3 inline-flex max-w-full items-center gap-1 break-all text-[13.5px] font-medium text-violet hover:underline">
            {link} <ArrowUpRight className="size-3.5 shrink-0" />
          </a>
        )}
        <p className="mt-3 text-[12.5px] text-ink-3">
          {item.source === "public"
            ? "Stored as our own paraphrase plus the link. The story's text was never saved."
            : "Paraphrased with personal details removed when the user pasted it. The original message isn't stored, and the organization isn't shown here."}
          {item.reviewed_at && ` Last reviewed ${fullDate(item.reviewed_at)}.`}
        </p>
      </section>

      {specs.length > 0 && (
        <section className="mt-6 rounded-[6px] border border-violet bg-sheet p-5">
          <h2 className="font-mono text-[11px] font-semibold tracking-[0.1em] text-violet">RULE SPEC FROM THIS REJECTION</h2>
          {specs.map((s) => (
            <div key={s.id} className="mt-2">
              <p className="text-[15px] font-bold">{s.proposed_rule_id && <span className="mr-2 font-mono text-[13px]">{s.proposed_rule_id}</span>}{s.title}</p>
              <p className="mt-1 text-[14px] text-ink-2">{s.detection}</p>
              <p className="mt-1 font-mono text-[12px] text-ink-3 uppercase">{s.status} · {s.severity} · {s.platform}</p>
            </div>
          ))}
        </section>
      )}

      <div className="mt-10">
        <ReviewForm item={item} rules={rules} hasSpec={specs.length > 0} />
      </div>
    </main>
  );
}
