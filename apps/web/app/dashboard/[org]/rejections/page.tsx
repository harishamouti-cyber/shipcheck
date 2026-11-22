import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { getAiQuota, getOrg, listApps, listRejections } from "@/lib/data";
import { PLATFORM_LABEL, timeAgo } from "@/lib/format";
import { PasteRejection } from "@/components/dashboard/rejection-forms";

export const metadata: Metadata = { title: "Rejections" };

export default async function RejectionsPage({ params }: { params: Promise<{ org: string }> }) {
  const { org: slug } = await params;
  const org = await getOrg(slug);
  const [rejections, apps, quota] = await Promise.all([listRejections(org.id), listApps(org.id), getAiQuota(org.id)]);

  return (
    <main className="mx-auto max-w-[960px] px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="font-display text-[34px] font-extrabold leading-none tracking-[-0.03em]">Rejections</h1>
        {quota && (
          <p className="font-mono text-[12px] text-ink-2 tabular">
            AI THIS MONTH · {quota.used}
            {quota.limit !== null ? ` / ${quota.limit}` : ""} ({quota.plan})
          </p>
        )}
      </div>
      <p className="mt-3 max-w-[65ch] text-[15.5px] text-ink-2">
        Paste a rejection from App Review or Google Play. ShipCheck breaks it down, links the rule that would have caught it, and drafts your reply.
      </p>

      <section className="mt-8 rounded-[6px] border border-rule bg-sheet p-5 sm:p-6">
        <PasteRejection orgId={org.id} slug={slug} apps={apps.map((a) => ({ id: a.id, name: a.name, platform: a.platform }))} />
      </section>

      <h2 className="mt-12 text-[18px] font-bold">Earlier rejections</h2>
      {rejections.length === 0 ? (
        <p className="mt-3 rounded-[6px] border border-dashed border-rule bg-sheet p-6 text-[14.5px] text-ink-2">
          None yet. Each rejection you add here helps ShipCheck catch the same problem before your next submission.
        </p>
      ) : (
        <ul className="mt-4 divide-y divide-rule overflow-hidden rounded-[6px] border border-rule bg-sheet">
          {rejections.map((r) => (
            <li key={r.id}>
              <Link href={`/dashboard/${slug}/rejections/${r.id}`} className="flex items-start gap-4 px-5 py-4 hover:bg-paper">
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2 font-mono text-[12px] text-ink-2">
                    <span>{r.platform === "unknown" ? "Unknown store" : PLATFORM_LABEL[r.platform]}</span>
                    {r.guidelines.map((g) => (
                      <span key={g} className="rounded-[4px] bg-paper-2 px-1.5 py-0.5 text-ink">{g}</span>
                    ))}
                    {r.store_codes.map((c) => (
                      <span key={c} className="rounded-[4px] bg-ink px-1.5 py-0.5 text-white">{c}</span>
                    ))}
                  </span>
                  <span className="mt-1.5 line-clamp-2 block text-[14.5px] text-ink">{r.summary}</span>
                </span>
                <span className="shrink-0 text-[13px] text-ink-3">{timeAgo(r.created_at)}</span>
                <ArrowRight className="mt-0.5 size-4 shrink-0 text-ink-3" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
