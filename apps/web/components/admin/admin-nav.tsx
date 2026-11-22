"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

export function AdminNav() {
  const path = usePathname();
  const items = [
    { href: "/admin", label: "Review queue", active: path === "/admin" || path.startsWith("/admin/rejections") },
    { href: "/admin/import", label: "Import a story", active: path.startsWith("/admin/import") },
    { href: "/admin/stats", label: "Rule stats", active: path.startsWith("/admin/stats") },
  ];
  return (
    <nav className="-mb-px flex gap-1 overflow-x-auto" aria-label="Admin">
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
