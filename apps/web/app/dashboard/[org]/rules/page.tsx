import type { Metadata } from "next";
import { getOrg } from "@/lib/data";
import { accuracyStats, ruleSeenCounts } from "@/lib/learning/data";
import { AccuracyFigure, RuleTable } from "@/components/dashboard/rule-table";

export const metadata: Metadata = { title: "Rules" };

export default async function RulesPage({ params }: { params: Promise<{ org: string }> }) {
  const { org: slug } = await params;
  await getOrg(slug);
  const [seen, accuracy] = await Promise.all([ruleSeenCounts(), accuracyStats(50)]);

  return (
    <main className="mx-auto max-w-[1080px] px-4 py-10 sm:px-6">
      <h1 className="font-display text-[34px] font-extrabold leading-none tracking-[-0.03em]">Rules</h1>
      <p className="mt-3 max-w-[65ch] text-[15.5px] text-ink-2">
        Every check ShipCheck runs, and how often real App Review and Google Play rejections have pointed at it. Counts come from rejections pasted by all ShipCheck users and from public stories; nobody&apos;s details are shared.
      </p>

      <section className="mt-8 flex flex-wrap items-end justify-between gap-6 rounded-[6px] border border-rule bg-sheet p-6" aria-label="Accuracy">
        <AccuracyFigure caught={accuracy?.caught ?? 0} total={accuracy?.rejections ?? 0} />
        <p className="max-w-[40ch] text-[13.5px] leading-relaxed text-ink-2">
          Report what the store decided from any scan page. ShipCheck reduces rejection risk; it can&apos;t guarantee approval.
        </p>
      </section>

      <div className="mt-8">
        <RuleTable seen={seen} showFix />
      </div>
    </main>
  );
}
