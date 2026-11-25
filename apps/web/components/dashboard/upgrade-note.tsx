import Link from "next/link";
import { Lock } from "lucide-react";

/** Shown in place of a feature the plan doesn't include. */
export function UpgradeNote({ slug, title, body, plan, className }: { slug: string; title: string; body: string; plan: "Pro" | "Agency"; className?: string }) {
  return (
    <div className={`flex flex-wrap items-center gap-4 rounded-[6px] border border-rule bg-sheet p-5 ${className ?? ""}`}>
      <Lock className="size-5 shrink-0 text-violet" />
      <div className="min-w-[16rem] flex-1">
        <p className="text-[15.5px] font-bold">{title}</p>
        <p className="mt-0.5 text-[14.5px] text-ink-2">{body}</p>
      </div>
      <Link href={`/dashboard/${slug}/billing`} className="inline-flex h-9 items-center rounded-[6px] bg-ink px-4 text-[14px] font-medium text-white hover:bg-[#2a2e33]">See {plan}</Link>
    </div>
  );
}
