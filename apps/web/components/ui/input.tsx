import * as React from "react";
import { cn } from "@/lib/utils";

export function Input({ className, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      className={cn(
        "h-10 w-full rounded-[7px] border border-rule bg-sheet px-3 text-[15px] text-ink placeholder:text-ink-3 transition-[border-color,box-shadow] duration-150 hover:border-ink-3 focus:border-violet focus:shadow-[0_0_0_3px_rgba(91,63,217,.15)] focus:outline-none aria-invalid:border-red disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

export function Label({ className, ...props }: React.ComponentProps<"label">) {
  return <label className={cn("mb-1.5 block text-sm font-medium text-ink", className)} {...props} />;
}

export function Select({ className, ...props }: React.ComponentProps<"select">) {
  return (
    <select
      className={cn(
        "h-10 w-full rounded-[7px] border border-rule bg-sheet px-3 text-[15px] text-ink hover:border-ink-3 focus:border-violet focus:outline-none",
        className,
      )}
      {...props}
    />
  );
}
