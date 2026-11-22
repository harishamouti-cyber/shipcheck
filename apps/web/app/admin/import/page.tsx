import type { Metadata } from "next";
import { ImportForm } from "@/components/admin/import-form";

export const metadata: Metadata = { title: "Import a story" };

const RULES: [string, string][] = [
  ["Only public pages", "https links to pages anyone can open without signing in. Links into private networks are refused."],
  ["Site rules first", "We follow each site's robots.txt and never read Reddit or X automatically. GitHub issues come through GitHub's public API."],
  ["Our words, not theirs", "The AI writes a paraphrase. An answer that copies ten words in a row from the story is thrown out and rewritten."],
  ["Nothing personal", "Names, emails, IDs and links are stripped before the text is summarised. Only the summary and the link are saved."],
];

export default function ImportPage() {
  return (
    <main className="mx-auto max-w-[1080px] px-4 py-10 sm:px-6">
      <h1 className="font-display text-[34px] font-extrabold leading-none tracking-[-0.03em]">Import a public story</h1>
      <p className="mt-3 max-w-[62ch] text-[15.5px] text-ink-2">
        Seed the rules from rejections other developers wrote about. The story is summarised into the same shape as a pasted rejection and lands in the review queue as a draft.
      </p>
      <div className="mt-8 grid gap-8 lg:grid-cols-[1fr_320px]">
        <section className="rounded-[6px] border border-rule bg-sheet p-5 sm:p-6">
          <ImportForm />
        </section>
        <aside aria-label="How importing works">
          <dl className="divide-y divide-rule border-y border-rule">
            {RULES.map(([k, v], i) => (
              <div key={k} className="grid grid-cols-[28px_1fr] gap-x-2 py-3.5">
                <span className="font-mono text-[12px] text-ink-3 tabular">{String(i + 1).padStart(2, "0")}</span>
                <dt className="text-[14.5px] font-bold">{k}</dt>
                <dd className="col-start-2 mt-0.5 text-[13.5px] leading-relaxed text-ink-2">{v}</dd>
              </div>
            ))}
          </dl>
        </aside>
      </div>
    </main>
  );
}
