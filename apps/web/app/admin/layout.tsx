import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Wordmark } from "@/components/proof/marks";
import { AdminNav } from "@/components/admin/admin-nav";
import { requireAdmin } from "@/lib/learning/data";

export const metadata: Metadata = { title: { template: "%s · ShipCheck admin", default: "ShipCheck admin" }, robots: { index: false } };

/** ShipCheck staff only. Everyone else gets a 404 (the page doesn't confirm it exists). */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const { user } = await requireAdmin();
  return (
    <div className="min-h-dvh bg-paper">
      <header className="sticky top-0 z-30 border-b border-ink bg-ink text-white">
        <div className="mx-auto flex h-14 max-w-[1280px] items-center gap-4 px-4 sm:px-6">
          <Link href="/admin" aria-label="Admin home" className="flex items-center gap-3">
            <Wordmark className="text-[19px] text-white" />
            <span className="rounded-[4px] bg-violet px-1.5 py-0.5 font-mono text-[10.5px] font-semibold tracking-[0.1em]">RULES DESK</span>
          </Link>
          <div className="ml-auto flex items-center gap-3">
            <span className="hidden max-w-[220px] truncate text-[14px] text-white/70 sm:block">{user.email}</span>
            <Link href="/dashboard" className="inline-flex h-8 items-center gap-1.5 rounded-[6px] px-2.5 text-[14px] font-medium text-white hover:bg-white/10">
              <ArrowLeft className="size-4" /> Dashboard
            </Link>
          </div>
        </div>
      </header>
      <div className="border-b border-rule bg-sheet">
        <div className="mx-auto max-w-[1280px] px-4 pt-3 sm:px-6">
          <AdminNav />
        </div>
      </div>
      {children}
    </div>
  );
}
