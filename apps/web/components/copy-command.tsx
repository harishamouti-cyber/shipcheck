"use client";
import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { cn } from "@/lib/utils";

/** A shell command with a copy button. */
export function CopyCommand({ command, className, tone = "ink" }: { command: string; className?: string; tone?: "ink" | "sheet" }) {
  const [copied, setCopied] = useState(false);
  return (
    <div
      className={cn(
        "flex min-w-0 items-center gap-3 rounded-[8px] py-1.5 pl-4 pr-1.5 font-mono text-[14px]",
        tone === "ink" ? "bg-ink text-white" : "border border-rule bg-sheet text-ink",
        className,
      )}
    >
      <span aria-hidden className={tone === "ink" ? "text-[#7fd1f0]" : "text-ink-3"}>
        $
      </span>
      <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap py-2">{command}</code>
      <button
        type="button"
        onClick={async () => {
          await navigator.clipboard.writeText(command);
          setCopied(true);
          setTimeout(() => setCopied(false), 1600);
        }}
        className={cn(
          "grid size-9 shrink-0 place-items-center rounded-[6px] transition-colors",
          tone === "ink" ? "text-white/70 hover:bg-white/10 hover:text-white" : "text-ink-3 hover:bg-paper-2 hover:text-ink",
        )}
        aria-label={copied ? "Copied" : `Copy command: ${command}`}
      >
        {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
      </button>
    </div>
  );
}
