import type { Metadata } from "next";
import Link from "next/link";
import { accuracyStats, listRuleSpecs, queueCounts, ruleSeenCounts } from "@/lib/learning/data";
import { AccuracyFigure, RuleTable } from "@/components/dashboard/rule-table";
import { SeverityMark } from "@/components/proof/marks";
import { timeAgo } from "@/lib/format";

export const metadata: Metadata = { title: "Rule stats" };

export default async function StatsPage() {
  const [seen, accuracy, counts, specs] = await Promise.all([ruleSeenCounts(), accuracyStats(50), queueCounts(), listRuleSpecs()]);
  const tiles: [string, number, string?][] = [
    ["Waiting for review", counts.draft, "/admin?status=draft"],
    ["Approved", counts.approved, "/admin?status=approved"],
    ["Rule specs to build", specs.filter((s) => s.status === "spec").length],
    ["Approvals with blockers", accuracy?.approvedWithBlockers ?? 0],
  ];

  return (
    <main className="mx-auto max-w-[1080px] px-4 py-10 sm:px-6">
      <h1 className="font-display text-[34px] font-extrabold leading-none tracking-[-0.03em]">Rule stats</h1>
      <p className="mt-3 max-w-[62ch] text-[15.5px] text-ink-2">How often real rejections hit each rule, and how many of them ShipCheck caught first.</p>

      <section className="mt-8 grid gap-px overflow-hidden rounded-[6px] border border-ink bg-ink lg:grid-cols-[1.1fr_1fr]" aria-label="Accuracy">
        <div className="bg-sheet p-6">
          <h2 className="font-mono text-[11px] font-semibold tracking-[0.1em] text-ink-3">ACCURACY · LAST {accuracy?.rejections || 50} REPORTED REJECTIONS</h2>
          <AccuracyFigure caught={accuracy?.caught ?? 0} total={accuracy?.rejections ?? 0} className="mt-4" />
          <p className="mt-4 text-[12.5px] leading-relaxed text-ink-3">
            Worked out in code when the user links a parsed rejection (its linked rules against the scan&apos;s findings); otherwise their own answer, which can only count as caught if the scan had findings.
          </p>
        </div>
        <dl className="grid grid-cols-2 gap-px bg-rule">
          {tiles.map(([k, v, href]) => (
            <div key={k} className="bg-sheet p-5">
              <dt className="text-[13px] text-ink-2">{k}</dt>
              <dd className="mt-1 font-display text-[32px] font-extrabold leading-none tabular">
                {href ? <Link href={href} className="hover:text-violet">{v}</Link> : v}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="mt-12" aria-labelledby="seen-h">
        <h2 id="seen-h" className="text-[18px] font-bold">Times seen per rule</h2>
        <p className="mt-1 mb-4 text-[14px] text-ink-2">Links from pasted rejections and public stories, drafts included. Rejected drafts don&apos;t count.</p>
        <RuleTable seen={seen} />
      </section>

      <section className="mt-12" aria-labelledby="specs-h">
        <h2 id="specs-h" className="text-[18px] font-bold">Rule specs</h2>
        <p className="mt-1 mb-4 text-[14px] text-ink-2">Approved rejections no rule covers yet. A developer writes each check and its fixture in packages/core.</p>
        {specs.length === 0 ? (
          <p className="rounded-[6px] border border-dashed border-rule bg-sheet p-5 text-[14.5px] text-ink-2">No specs yet. Approve a rejection with &ldquo;Needs a new rule&rdquo; ticked to add one.</p>
        ) : (
          <ul className="divide-y divide-rule overflow-hidden rounded-[6px] border border-rule bg-sheet">
            {specs.map((s) => (
              <li key={s.id} className="flex gap-3 px-5 py-4">
                <SeverityMark severity={s.severity} className="mt-1" />
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-baseline gap-x-2 text-[15px] font-bold">
                    {s.proposed_rule_id && <span className="font-mono text-[13px]">{s.proposed_rule_id}</span>}
                    {s.title}
                  </p>
                  <p className="mt-1 text-[14px] leading-relaxed text-ink-2">{s.detection}</p>
                  <p className="mt-1.5 font-mono text-[12px] text-ink-3 uppercase">
                    {s.status} · {s.platform} · {timeAgo(s.created_at)}
                    {s.from_rejection_id && (
                      <>
                        {" · "}
                        <Link href={`/admin/rejections/${s.from_rejection_id}`} className="text-violet normal-case hover:underline">source rejection</Link>
                      </>
                    )}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
