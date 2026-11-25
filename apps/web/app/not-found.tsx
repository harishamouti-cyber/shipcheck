import Link from "next/link";
import { Button } from "@/components/ui/button";
import { LogoMark } from "@/components/proof/marks";

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center bg-paper px-4">
      <div className="text-center">
        <LogoMark className="mx-auto size-8" />
        <h1 className="mt-6 font-display text-[44px] font-extrabold leading-none tracking-[-0.03em]">Not on this proof</h1>
        <p className="mt-3 text-[16px] text-ink-2">The page doesn&apos;t exist, or it belongs to an organization you&apos;re not in.</p>
        <Button asChild className="mt-8">
          <Link href="/dashboard">Back to the dashboard</Link>
        </Button>
      </div>
    </main>
  );
}
