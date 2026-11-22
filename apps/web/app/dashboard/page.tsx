import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, Plus } from "lucide-react";
import { listOrgs } from "@/lib/data";
import { CreateOrgForm } from "@/components/dashboard/forms";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Organizations" };

export default async function DashboardHome() {
  const orgs = await listOrgs();
  if (orgs.length === 1) redirect(`/dashboard/${orgs[0]!.slug}`);

  if (orgs.length === 0) {
    return (
      <main className="mx-auto max-w-[560px] px-4 py-16 sm:px-6">
        <h1 className="font-display text-[40px] font-extrabold leading-none tracking-[-0.03em]">Set up your organization</h1>
        <p className="mt-4 text-[16px] leading-relaxed text-ink-2">
          An organization holds your apps, their scans and your team. Agencies usually make one for the studio and add every client app to it.
        </p>
        <div className="mt-8 rounded-[6px] border border-rule bg-sheet p-6">
          <CreateOrgForm />
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-[880px] px-4 py-12 sm:px-6">
      <div className="flex items-end justify-between gap-4">
        <h1 className="font-display text-[36px] font-extrabold leading-none tracking-[-0.03em]">Organizations</h1>
        <Button asChild variant="outline" size="sm">
          <Link href="/dashboard/new"><Plus /> New organization</Link>
        </Button>
      </div>
      <ul className="mt-8 divide-y divide-rule overflow-hidden rounded-[6px] border border-rule bg-sheet">
        {orgs.map((o) => (
          <li key={o.id}>
            <Link href={`/dashboard/${o.slug}`} className="flex items-center gap-4 px-5 py-4 hover:bg-paper">
              <span className="flex-1">
                <span className="block text-[16px] font-bold">{o.name}</span>
                <span className="font-mono text-[12.5px] text-ink-3">/{o.slug}</span>
              </span>
              <span className="font-mono text-[11px] font-semibold tracking-[0.08em] text-ink-2 uppercase">{o.role}</span>
              <ArrowRight className="size-4 text-ink-3" />
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
