import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight, ChevronRight } from "lucide-react";
import { BUILTIN_RULES } from "@shipcheck/core";
import { getOrg, getRejection } from "@/lib/data";
import { PLATFORM_LABEL, fullDate } from "@/lib/format";
import { SeverityMark } from "@/components/proof/marks";
import { ReplyDrafter } from "@/components/dashboard/rejection-forms";

export const metadata: Metadata = { title: "Rejection" };

export default async function RejectionPage({ params }: { params: Promise<{ org: string; id: string }> }) {
  const { org: slug, id } = await params;
  const org = await getOrg(slug);
  const r = await getRejection(org.id, id);
  const rules = BUILTIN_RULES.filter((rule) => r.linked_rule_ids.includes(rule.id));
  const sections: [string, string | null][] = [
    ["What the reviewer objected to", r.root_cause],
    ["What likely caused it", r.triggered_by],
    ["What to change", r.fix],
  ];

  return (
    <main className="mx-auto max-w-[960px] px-4 py-10 sm:px-6">
      <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-[14px] text-ink-2">
        <Link href={`/dashboard/${slug}/rejections`} className="hover:text-ink">Rejections</Link>
        <ChevronRight className="size-3.5" />
        <span className="text-ink">{fullDate(r.created_at)}</span>
      </nav>

      <section className="mt-5 rounded-[6px] border border-ink bg-sheet p-5 sm:p-7">
        <div className="flex flex-wrap items-center gap-2 font-mono text-[12px]">
          <span className="text-ink-2">{r.platform === "unknown" ? "Unknown store" : PLATFORM_LABEL[r.platform]}</span>
          {r.guidelines.map((g) => (
            <span key={g} className="rounded-[4px] bg-paper-2 px-1.5 py-0.5 text-ink">Guideline {g}</span>
          ))}
          {r.store_codes.map((c) => (
            <span key={c} className="rounded-[4px] bg-ink px-1.5 py-0.5 text-white">{c}</span>
          ))}
        </div>
        <h1 className="mt-3 max-w-[60ch] text-[22px] font-bold leading-snug">{r.summary}</h1>
        <dl className="mt-6 grid gap-5 sm:grid-cols-3">
          {sections.map(([k, v]) => (
            <div key={k}>
              <dt className="font-mono text-[10.5px] font-semibold tracking-[0.1em] text-ink-3 uppercase">{k}</dt>
              <dd className="mt-1 text-[14.5px] leading-relaxed text-ink">{v || "—"}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-6 text-[12.5px] text-ink-3">Summarised with personal details removed. The original message isn&apos;t stored.</p>
      </section>

      <section className="mt-8" aria-labelledby="rules-h">
        <h2 id="rules-h" className="text-[18px] font-bold">ShipCheck rules that catch this</h2>
        {rules.length === 0 ? (
          <p className="mt-3 rounded-[6px] border border-dashed border-rule bg-sheet p-5 text-[14.5px] text-ink-2">
            No built-in rule covers this yet. It&apos;s saved as a draft so the rules team can turn it into a new check.
          </p>
        ) : (
          <ul className="mt-3 space-y-2">
            {rules.map((rule) => (
              <li key={rule.id} className="flex gap-3 rounded-[6px] border border-rule bg-sheet p-4">
                <SeverityMark severity={rule.severity} className="mt-0.5" />
                <div className="min-w-0">
                  <p className="font-mono text-[12.5px] font-semibold">{rule.id}</p>
                  <p className="text-[15px] font-bold">{rule.title}</p>
                  <p className="mt-1 text-[14px] leading-relaxed text-ink-2">{rule.fix}</p>
                  <a href={rule.sourceUrl} target="_blank" rel="noreferrer" className="mt-1.5 inline-flex items-center gap-1 text-[13.5px] font-medium text-violet hover:underline">
                    {rule.guideline} <ArrowUpRight className="size-3.5" />
                  </a>
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-[12.5px] text-ink-3">Linked by matching the store code or guideline in code, not by AI.</p>
      </section>

      <section className="mt-10 rounded-[6px] border border-rule bg-sheet p-5 sm:p-6" aria-labelledby="reply-h">
        <h2 id="reply-h" className="text-[18px] font-bold">Reply to App Review</h2>
        <p className="mt-1 mb-5 text-[14.5px] text-ink-2">A short, polite reply for the Resolution Center (or a Play appeal). Edit it before you send.</p>
        <ReplyDrafter rejectionId={r.id} initialReply={r.reply_draft} />
      </section>
    </main>
  );
}
