import Link from "next/link";
import { ControlStrip, Wordmark } from "@/components/proof/marks";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <aside className="relative hidden flex-col justify-between bg-cyan p-10 lg:flex">
        <Link href="/" aria-label="ShipCheck home">
          <Wordmark />
        </Link>
        <div>
          <ControlStrip className="mb-6" />
          <p className="max-w-[26rem] font-display text-[44px] font-extrabold leading-[0.95] tracking-[-0.03em]">
            Every app you ship, proofed before App Review sees it.
          </p>
        </div>
        <p className="text-[14px] text-cyan-ink">ShipCheck reduces rejection risk. It can&apos;t guarantee approval.</p>
      </aside>
      <main className="flex flex-col bg-paper px-4 py-8 sm:px-10">
        <Link href="/" className="lg:hidden" aria-label="ShipCheck home">
          <Wordmark />
        </Link>
        <div className="mx-auto flex w-full max-w-[400px] flex-1 flex-col justify-center py-12">{children}</div>
      </main>
    </div>
  );
}
