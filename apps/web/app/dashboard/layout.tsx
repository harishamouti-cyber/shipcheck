import Link from "next/link";
import { LogOut, Stamp } from "lucide-react";
import { Wordmark } from "@/components/proof/marks";
import { requireUser } from "@/lib/data";
import { isPlatformAdmin } from "@/lib/learning/data";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { user } = await requireUser();
  const admin = await isPlatformAdmin();
  return (
    <div className="min-h-dvh bg-paper print:bg-white">
      <header className="sticky top-0 z-30 border-b border-ink bg-cyan print:hidden">
        <div className="mx-auto flex h-14 max-w-[1280px] items-center gap-4 px-4 sm:px-6">
          <Link href="/dashboard" aria-label="Dashboard home">
            <Wordmark className="text-[19px]" />
          </Link>
          <div className="ml-auto flex items-center gap-2">
            {admin && (
              <Link href="/admin" className="inline-flex h-8 items-center gap-1.5 rounded-[6px] bg-ink px-2.5 text-[14px] font-medium text-white hover:bg-[#2a2e33]">
                <Stamp className="size-4" /> Rules desk
              </Link>
            )}
            <span className="hidden max-w-[220px] truncate text-[14px] text-cyan-ink sm:block">{user.email}</span>
            <form action="/auth/signout" method="post">
              <button
                type="submit"
                className="inline-flex h-8 items-center gap-1.5 rounded-[6px] px-2.5 text-[14px] font-medium text-ink hover:bg-ink/10"
              >
                <LogOut className="size-4" /> Sign out
              </button>
            </form>
          </div>
        </div>
      </header>
      {children}
    </div>
  );
}
