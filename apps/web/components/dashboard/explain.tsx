"use client";

import { useState } from "react";
import { BookOpenText, Check, Copy, Loader2, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { Explanation } from "@/lib/ai/explain";

type Quota = { plan: string; limit: number | null; used: number; remaining: number | null };
type Result = { value: Explanation; cached: boolean; provider: string; model: string; quota: Quota };
type State = { kind: "idle" } | { kind: "loading" } | { kind: "done"; result: Result } | { kind: "error"; message: string; code?: string };

export function CodeBlock({ code, file, language, prose = false }: { code: string; file?: string; language?: string; prose?: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="overflow-hidden rounded-[6px] border border-rule bg-sheet">
      <div className="flex items-center gap-2 border-b border-rule bg-paper px-3 py-1.5 font-mono text-[11.5px] text-ink-2">
        <span className="min-w-0 flex-1 truncate">{file || language || "code"}</span>
        <button
          type="button"
          onClick={async () => {
            await navigator.clipboard.writeText(code);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
          className="inline-flex items-center gap-1 rounded-[4px] px-1.5 py-0.5 hover:bg-paper-2 hover:text-ink"
          aria-label={copied ? "Copied" : "Copy code"}
        >
          {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      {prose ? (
        <p className="max-w-[75ch] whitespace-pre-wrap p-4 text-[14.5px] leading-relaxed text-ink">{code}</p>
      ) : (
        <pre className="overflow-x-auto p-3 font-mono text-[12.5px] leading-[1.65] text-ink">
          <code>{code}</code>
        </pre>
      )}
    </div>
  );
}

function quotaText(q: Quota) {
  if (q.limit === null) return "Unlimited explanations on your plan";
  return `${q.remaining} of ${q.limit} AI requests left this month`;
}

/** "Explain & fix": asks the AI to explain one finding. The rule already decided it; this only explains. */
export function ExplainFinding({ findingId }: { findingId: number }) {
  const [state, setState] = useState<State>({ kind: "idle" });

  async function run() {
    setState({ kind: "loading" });
    try {
      const res = await fetch("/api/ai/explain", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ findingId }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) return setState({ kind: "error", message: body.error ?? `Request failed (${res.status}).`, code: body.code });
      setState({ kind: "done", result: body as Result });
    } catch {
      setState({ kind: "error", message: "Couldn't reach ShipCheck. Check your connection and try again." });
    }
  }

  if (state.kind === "idle") {
    return (
      <Button type="button" variant="outline" size="sm" onClick={run} className="mt-4">
        <BookOpenText /> Explain &amp; fix
      </Button>
    );
  }

  if (state.kind === "loading") {
    return (
      <div className="mt-4 rounded-[6px] border border-[#d9d1f7] bg-[#f6f3fe] p-4" role="status" aria-live="polite">
        <p className="flex items-center gap-2 text-[13.5px] font-medium text-violet">
          <Loader2 className="size-4 animate-spin" /> Writing the explanation…
        </p>
        <div className="mt-3 space-y-2" aria-hidden>
          {[92, 78, 85, 60].map((w) => (
            <div key={w} className="h-2.5 animate-pulse rounded-full bg-[#e4ddfb]" style={{ width: `${w}%` }} />
          ))}
        </div>
      </div>
    );
  }

  if (state.kind === "error") {
    return (
      <div
        role="alert"
        className={cn(
          "mt-4 flex flex-wrap items-center gap-3 rounded-[6px] border px-3 py-2.5 text-[14px]",
          state.code === "limit" || state.code === "not_configured" ? "border-amber bg-amber-tint text-amber-text" : "border-red bg-red-tint text-red-text",
        )}
      >
        <span className="flex-1">{state.message}</span>
        {state.code !== "limit" && state.code !== "not_configured" && (
          <Button type="button" variant="outline" size="sm" onClick={run}>
            <RotateCw /> Try again
          </Button>
        )}
      </div>
    );
  }

  const { value: e, cached, provider, quota } = state.result;
  const demo = provider === "demo";
  return (
    <section aria-label="AI explanation" className="mt-4 rounded-[6px] border border-[#d9d1f7] bg-[#f6f3fe] p-4 sm:p-5">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold tracking-[0.08em] text-violet uppercase">
          <BookOpenText className="size-3.5" /> Explanation
        </span>
        {demo && <span className="rounded-[4px] bg-violet px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-[0.08em] text-white">DEMO</span>}
        <span className="ml-auto text-[12px] text-ink-3">{cached ? "Saved answer · free" : quotaText(quota)}</span>
      </header>
      <p className="mt-3 max-w-[75ch] text-[15.5px] font-medium leading-snug text-ink">{e.summary}</p>
      <p className="mt-2 max-w-[75ch] text-[14.5px] leading-relaxed text-ink-2">{e.why}</p>
      <ol className="mt-4 max-w-[75ch] space-y-1.5 text-[14.5px] leading-relaxed text-ink">
        {e.steps.map((s, i) => (
          <li key={i} className="flex gap-3">
            <span className="mt-[3px] grid size-5 shrink-0 place-items-center rounded-full bg-violet font-mono text-[11px] font-semibold text-white tabular">{i + 1}</span>
            <span>{s}</span>
          </li>
        ))}
      </ol>
      {e.code.snippet && (
        <div className="mt-4">
          <CodeBlock code={e.code.snippet} file={e.code.file} language={e.code.language} />
        </div>
      )}
      {e.caveats && (
        <p className="mt-4 max-w-[75ch] rounded-[4px] bg-amber-tint px-3 py-2 text-[13.5px] leading-relaxed text-amber-text">
          <b>Check first:</b> {e.caveats}
        </p>
      )}
      <p className="mt-4 text-[12.5px] text-ink-3">
        {demo ? "Demo answer written in advance for this rule. " : "Written by AI from this rule. "}
        The rule decided the finding; review the fix before you apply it.
      </p>
    </section>
  );
}
