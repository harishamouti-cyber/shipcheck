import Link from "next/link";
import { ChevronsUpDown } from "lucide-react";
import { getOrg, listOrgs } from "@/lib/data";
import { OrgNav } from "@/components/dashboard/org-nav";

export default async function OrgLayout({ children, params }: { children: React.ReactNode; params: Promise<{ org: string }> }) {
  const { org: slug } = await params;
  const [org, orgs] = await Promise.all([getOrg(slug), listOrgs()]);
  return (
    <>
      <div className="border-b border-rule bg-sheet print:hidden">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center gap-x-6 gap-y-2 px-4 pt-3 sm:px-6">
          <details className="group relative">
            <summary className="flex cursor-pointer list-none items-center gap-2 rounded-[6px] py-1.5 pr-2 text-[15px] font-bold hover:text-ink-2 [&::-webkit-details-marker]:hidden">
              {org.name}
              <ChevronsUpDown className="size-3.5 text-ink-3" />
            </summary>
            <div className="absolute left-0 top-full z-40 mt-1 w-64 rounded-[6px] border border-rule bg-sheet p-1 shadow-[0_12px_32px_-8px_rgba(21,23,26,.25)]">
              {orgs.map((o) => (
                <Link key={o.id} href={`/dashboard/${o.slug}`} className="block rounded-[4px] px-3 py-2 text-[14px] hover:bg-paper aria-[current=true]:font-bold" aria-current={o.slug === slug}>
                  {o.name}
                </Link>
              ))}
              <Link href="/dashboard/new" className="mt-1 block border-t border-rule px-3 py-2 text-[14px] text-ink-2 hover:bg-paper">
                New organization…
              </Link>
            </div>
          </details>
          <OrgNav slug={slug} />
        </div>
      </div>
      {children}
    </>
  );
}
