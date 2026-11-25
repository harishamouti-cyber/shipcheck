"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

export function OrgNav({ slug }: { slug: string }) {
  const path = usePathname();
  const base = `/dashboard/${slug}`;
  const items = [
    { href: base, label: "Apps", active: path === base || path.startsWith(`${base}/apps`) || path.startsWith(`${base}/scans`) },
    { href: `${base}/upload`, label: "Upload a build", active: path.startsWith(`${base}/upload`) },
    { href: `${base}/rejections`, label: "Rejections", active: path.startsWith(`${base}/rejections`) },
    { href: `${base}/stores`, label: "Store accounts", active: path.startsWith(`${base}/stores`) },
    { href: `${base}/rules`, label: "Rules", active: path.startsWith(`${base}/rules`) },
    { href: `${base}/billing`, label: "Plan", active: path.startsWith(`${base}/billing`) },
    { href: `${base}/settings`, label: "Tokens & team", active: path.startsWith(`${base}/settings`) },
  ];
  return (
    <nav className="-mb-px flex gap-1 overflow-x-auto" aria-label="Organization">
      {items.map((i) => (
        <Link
          key={i.href}
          href={i.href}
          aria-current={i.active ? "page" : undefined}
          className={cn(
            "whitespace-nowrap border-b-2 px-3 pb-3 pt-2 text-[14.5px] font-medium transition-colors",
            i.active ? "border-ink text-ink" : "border-transparent text-ink-2 hover:text-ink",
          )}
        >
          {i.label}
        </Link>
      ))}
    </nav>
  );
}
