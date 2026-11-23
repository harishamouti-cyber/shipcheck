import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight, GitBranch, GitCommitHorizontal } from "lucide-react";
import { getApp, getOrg } from "@/lib/data";
import { PLATFORM_LABEL, SOURCE_LABEL, fullDate, timeAgo } from "@/lib/format";
import { VerdictTag, scoreColor } from "@/components/proof/marks";
import { Counts, Score } from "@/components/dashboard/score";
import { CopyCommand } from "@/components/copy-command";
import { DeclarationPanel } from "@/components/dashboard/declaration-panel";
import { getFindingLevels, getLatestDeclaration, getScanDataUse, getStoreConnections } from "@/lib/store/data";
import { rowToDeclaration } from "@/lib/store/declarations";
import { compareDeclaration, summarize } from "@shipcheck/core";

export const metadata: Metadata = { title: "Scan history" };

export default async function AppPage({ params }: { params: Promise<{ org: string; appId: string }> }) {
  const { org: slug, appId } = await params;
  const org = await getOrg(slug);
  const { app, scans } = await getApp(org.id, appId);
  const [declaration, connections] = await Promise.all([
    getLatestDeclaration(app.id, app.platform === "android" ? "google_play" : "app_store"),
    getStoreConnections(org.id),
  ]);
  const latestUse = scans[0] && declaration ? await getScanDataUse(scans[0].id) : null;
  const latestMismatches = latestUse && declaration ? compareDeclaration(latestUse, rowToDeclaration(declaration)) : null;
  const latest = scans[0];
  // The latest scan re-scored with its declaration mismatches, exactly like the scan page does.
  const shown =
    latest && latestMismatches?.length
      ? summarize(
          [...(await getFindingLevels(latest.id)), ...latestMismatches].map((f) => ({ ruleId: "", severity: f.severity, confidence: f.confidence, message: "", evidence: [] })),
        )
      : latest && { score: latest.score, verdict: latest.verdict, blocker: latest.blocker_count, warning: latest.warning_count, info: latest.info_count };
  const history = scans.slice(0, 30).reverse();

  return (
    <main className="mx-auto max-w-[1280px] px-4 py-10 sm:px-6">
      <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-[14px] text-ink-2">
        <Link href={`/dashboard/${slug}`} className="hover:text-ink">Apps</Link>
        <ChevronRight className="size-3.5" />
        <span className="text-ink">{app.name}</span>
      </nav>

      <div className="mt-4 grid gap-6 lg:grid-cols-[1fr_auto] lg:items-end">
        <div>
          <h1 className="font-display text-[38px] font-extrabold leading-none tracking-[-0.03em]">{app.name}</h1>
          <p className="mt-2 font-mono text-[13px] text-ink-2">
            {PLATFORM_LABEL[app.platform]} · {app.bundle_id}
          </p>
        </div>
        {latest && (
          <div className="flex items-center gap-6 rounded-[6px] border border-rule bg-sheet px-5 py-3">
            <div>
              <p className="font-mono text-[10.5px] font-semibold tracking-[0.1em] text-ink-3">LATEST SHIP SCORE</p>
              <Score value={shown!.score} className="text-[44px] leading-none" />
            </div>
            <div className="space-y-1.5">
              <VerdictTag verdict={shown!.verdict} />
              <Counts blocker={shown!.blocker} warning={shown!.warning} info={shown!.info} />
            </div>
          </div>
        )}
      </div>

      {history.length > 1 && (
        <figure className="mt-8 rounded-[6px] border border-rule bg-sheet p-5">
          <figcaption className="flex items-baseline justify-between font-mono text-[11px] font-semibold tracking-[0.08em] text-ink-3">
            <span>SHIP SCORE · LAST {history.length} SCANS</span>
            <span>0–100</span>
          </figcaption>
          <div className="mt-4 flex h-24 items-end gap-1.5" role="img" aria-label={`Ship Score history: ${history.map((s) => s.score).join(", ")}`}>
            {history.map((s) => (
              <Link
                key={s.id}
                href={`/dashboard/${slug}/scans/${s.id}`}
                title={`${s.score} · ${fullDate(s.created_at)}`}
                className="flex-1 rounded-t-[2px] opacity-85 transition-opacity hover:opacity-100"
                style={{ height: `${Math.max(4, s.score)}%`, background: scoreColor(s.score), maxWidth: 36 }}
              />
            ))}
          </div>
        </figure>
      )}

      <DeclarationPanel org={org} app={app} declaration={declaration} asc={connections.find((c) => c.type === "asc")}
        latest={
          latestMismatches
            ? { scanId: scans[0]!.id, missing: latestMismatches.length, blockers: latestMismatches.filter((m) => m.severity === "blocker").length }
            : null
        }
      />

      <h2 className="mt-10 text-[18px] font-bold">Scan history</h2>
      {scans.length === 0 ? (
        <div className="mt-4 rounded-[6px] border border-dashed border-rule bg-sheet p-8">
          <p className="text-[15px] font-medium">No scans yet.</p>
          <p className="mt-1 text-[14.5px] text-ink-2">
            Run the CLI with an API token, or upload a build. Uploads are matched to this app by its ID, <code className="font-mono">{app.bundle_id}</code>.
          </p>
          <CopyCommand command="npx shipcheck . --upload" tone="sheet" className="mt-5 max-w-md" />
        </div>
      ) : (
        <div className="relative mt-4 overflow-x-auto rounded-[6px] border border-rule bg-sheet">
          <table className="w-full min-w-[860px] text-left text-[14.5px]">
            <thead>
              <tr className="border-b border-rule font-mono text-[11px] tracking-[0.08em] text-ink-3 uppercase">
                <th scope="col" className="px-5 py-3 font-semibold">When</th>
                <th scope="col" className="py-3 pr-4 font-semibold">Source</th>
                <th scope="col" className="py-3 pr-4 font-semibold">Commit</th>
                <th scope="col" className="py-3 pr-4 font-semibold">Version</th>
                <th scope="col" className="py-3 pr-4 font-semibold">Verdict</th>
                <th scope="col" className="py-3 pr-4 text-right font-semibold">Score</th>
                <th scope="col" className="py-3 pr-5 font-semibold">Findings</th>
              </tr>
            </thead>
            <tbody>
              {scans.map((s) => (
                <tr key={s.id} className="border-b border-rule last:border-0 hover:bg-paper">
                  <td className="px-5 py-3">
                    <Link href={`/dashboard/${slug}/scans/${s.id}`} className="font-medium text-ink hover:underline" title={fullDate(s.created_at)}>
                      {timeAgo(s.created_at)}
                    </Link>
                  </td>
                  <td className="py-3 pr-4 text-ink-2">
                    {SOURCE_LABEL[s.source]}
                    {s.pr_number ? <span className="text-ink-3"> · PR {s.pr_number}</span> : null}
                  </td>
                  <td className="py-3 pr-4 font-mono text-[12.5px] text-ink-2">
                    {s.commit_sha ? (
                      <span className="inline-flex items-center gap-1"><GitCommitHorizontal className="size-3.5" />{s.commit_sha.slice(0, 7)}</span>
                    ) : "—"}
                    {s.branch && <span className="ml-2 inline-flex items-center gap-1 text-ink-3"><GitBranch className="size-3.5" />{s.branch}</span>}
                  </td>
                  <td className="py-3 pr-4 font-mono text-[12.5px] text-ink-2">{s.app_version ?? "—"}</td>
                  <td className="py-3 pr-4"><VerdictTag verdict={s.verdict} /></td>
                  <td className="py-3 pr-4 text-right"><Score value={s.score} className="text-[19px]" /></td>
                  <td className="py-3 pr-5"><Counts blocker={s.blocker_count} warning={s.warning_count} info={s.info_count} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
