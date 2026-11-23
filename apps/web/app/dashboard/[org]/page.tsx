import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Plus, Upload } from "lucide-react";
import { getOrg, listApps } from "@/lib/data";
import { PLATFORM_LABEL, SOURCE_LABEL, timeAgo } from "@/lib/format";
import { VerdictTag } from "@/components/proof/marks";
import { Counts, Score } from "@/components/dashboard/score";
import { CreateAppForm } from "@/components/dashboard/forms";
import { Button } from "@/components/ui/button";
import { CopyCommand } from "@/components/copy-command";
import { getLatestDeclarations, liveScores } from "@/lib/store/live-scores";

export const metadata: Metadata = { title: "Apps" };

export default async function OrgPage({ params }: { params: Promise<{ org: string }> }) {
  const { org: slug } = await params;
  const org = await getOrg(slug);
  const apps = await listApps(org.id);
  const scanned = apps.filter((a) => a.latest);
  // Same score as the scan page: stored findings plus mismatches with each app's store declaration.
  const live = await liveScores(scanned.map((a) => a.latest!), await getLatestDeclarations(scanned));
  const shown = (a: (typeof apps)[number]) => (a.latest ? live.get(a.latest.id)! : null);
  const red = scanned.filter((a) => shown(a)!.verdict === "RED").length;
  const yellow = scanned.filter((a) => shown(a)!.verdict === "YELLOW").length;

  return (
    <main className="mx-auto max-w-[1280px] px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[34px] font-extrabold leading-none tracking-[-0.03em]">Apps</h1>
          {apps.length > 0 && (
            <p className="mt-2 text-[15px] text-ink-2">
              {apps.length} {apps.length === 1 ? "app" : "apps"}
              {scanned.length > 0 && (
                <>
                  {" · "}
                  <span className={red ? "font-semibold text-red-text" : ""}>{red} on hold</span>
                  {" · "}
                  <span className={yellow ? "text-amber-text" : ""}>{yellow} with queries</span>
                  {" · "}
                  {scanned.length - red - yellow} passed
                </>
              )}
            </p>
          )}
        </div>
        <div className="flex gap-2">
          <Button asChild variant="outline" size="sm">
            <Link href={`/dashboard/${slug}/upload`}><Upload /> Upload a build</Link>
          </Button>
        </div>
      </div>

      {apps.length === 0 ? (
        <section className="mt-8 grid gap-px overflow-hidden rounded-[6px] border border-rule bg-rule lg:grid-cols-3">
          <div className="bg-sheet p-6">
            <h2 className="text-[16px] font-bold">Scan from your terminal or CI</h2>
            <p className="mt-2 text-[14.5px] leading-relaxed text-ink-2">
              Create an API token, then run the CLI with <code className="font-mono text-[13px]">--upload</code>. Apps appear here on their first scan.
            </p>
            <Button asChild size="sm" className="mt-5">
              <Link href={`/dashboard/${slug}/settings`}>Create an API token <ArrowRight /></Link>
            </Button>
          </div>
          <div className="bg-sheet p-6">
            <h2 className="text-[16px] font-bold">Drop in a build</h2>
            <p className="mt-2 text-[14.5px] leading-relaxed text-ink-2">Upload an .ipa, .apk or .aab. It&apos;s scanned on the server and deleted right after.</p>
            <Button asChild variant="outline" size="sm" className="mt-5">
              <Link href={`/dashboard/${slug}/upload`}><Upload /> Upload a build</Link>
            </Button>
          </div>
          <div className="bg-sheet p-6">
            <h2 className="text-[16px] font-bold">Try it locally first</h2>
            <p className="mt-2 text-[14.5px] leading-relaxed text-ink-2">No account needed. Nothing leaves your machine.</p>
            <CopyCommand command="npx shipcheck ./MyApp" tone="sheet" className="mt-5" />
          </div>
        </section>
      ) : (
        <div className="relative mt-8 overflow-x-auto rounded-[6px] border border-rule bg-sheet">
          <table className="w-full min-w-[820px] text-left text-[14.5px]">
            <thead>
              <tr className="border-b border-rule font-mono text-[11px] tracking-[0.08em] text-ink-3 uppercase">
                <th scope="col" className="px-5 py-3 font-semibold">App</th>
                <th scope="col" className="py-3 pr-4 font-semibold">Platform</th>
                <th scope="col" className="py-3 pr-4 font-semibold">Verdict</th>
                <th scope="col" className="py-3 pr-4 text-right font-semibold">Score</th>
                <th scope="col" className="py-3 pr-4 font-semibold">Findings</th>
                <th scope="col" className="py-3 pr-5 font-semibold">Last scan</th>
              </tr>
            </thead>
            <tbody>
              {apps.map((a) => (
                <tr key={a.id} className="group border-b border-rule last:border-0 hover:bg-paper">
                  <td className="px-5 py-3.5">
                    <Link href={`/dashboard/${slug}/apps/${a.id}`} className="font-bold text-ink group-hover:underline">
                      {a.name}
                    </Link>
                    <span className="block font-mono text-[12.5px] text-ink-3">{a.bundle_id}</span>
                  </td>
                  <td className="py-3.5 pr-4 text-ink-2">{PLATFORM_LABEL[a.platform]}</td>
                  <td className="py-3.5 pr-4">{a.latest ? <VerdictTag verdict={shown(a)!.verdict} /> : <span className="text-ink-3">Not scanned</span>}</td>
                  <td className="py-3.5 pr-4 text-right">{a.latest ? <Score value={shown(a)!.score} className="text-[22px]" /> : <span className="text-ink-3">—</span>}</td>
                  <td className="py-3.5 pr-4">{a.latest ? <Counts blocker={shown(a)!.blocker} warning={shown(a)!.warning} info={shown(a)!.info} /> : null}</td>
                  <td className="py-3.5 pr-5 text-ink-2">
                    {a.latest ? (
                      <>
                        {timeAgo(a.latest.created_at)}
                        <span className="block text-[12.5px] text-ink-3">{SOURCE_LABEL[a.latest.source]} · {a.scanCount} {a.scanCount === 1 ? "scan" : "scans"}</span>
                      </>
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <details className="group mt-8 rounded-[6px] border border-rule bg-sheet">
        <summary className="flex cursor-pointer list-none items-center gap-2 px-5 py-4 text-[15px] font-medium [&::-webkit-details-marker]:hidden">
          <Plus className="size-4 transition-transform group-open:rotate-45" /> Add an app by hand
          <span className="font-normal text-ink-3">· uploads also create apps automatically</span>
        </summary>
        <div className="border-t border-rule px-5 py-5">
          <CreateAppForm orgId={org.id} orgSlug={slug} />
        </div>
      </details>
    </main>
  );
}
