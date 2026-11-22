"use client";

import { useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowUpRight } from "lucide-react";
import { ControlStrip, RegMark, SeverityMark, VerdictStamp } from "@/components/proof/marks";
import { SAMPLE_FILE, SAMPLE_FINDINGS, SAMPLE_LINES, SAMPLE_SUMMARY } from "./sample";

const PITCH = 28; // px per code line: the proof's line pitch
const ease = [0.16, 1, 0.3, 1] as const;

/**
 * The hero's press proof: real ShipCheck output on the sample app.
 * Choose a margin mark and the proofreader's red leader redraws to its finding.
 */
export function ProofSheet() {
  const [active, setActive] = useState(0);
  const reduce = useReducedMotion();
  const finding = SAMPLE_FINDINGS[active]!;
  const lineIndex = SAMPLE_LINES.findIndex((l) => l.n === finding.line);
  const codeHeight = SAMPLE_LINES.length * PITCH;
  // Leader: from the margin mark down the gutter to the finding note below the code.
  const y = lineIndex * PITCH + PITCH / 2;
  const leader = `M 14 ${y} V ${codeHeight + 30} H 44`;

  return (
    <figure className="crop-marks relative rounded-[2px] bg-sheet text-ink shadow-[0_2px_4px_rgba(0,40,60,.12),0_28px_60px_-12px_rgba(0,40,60,.45)]">
      {/* sheet header: job line + control strip */}
      <div className="flex items-center justify-between gap-4 border-b border-ink px-5 py-3 sm:px-7">
        <div className="flex min-w-0 items-center gap-2.5 font-mono text-[11px] font-semibold tracking-[0.08em] text-ink-2">
          <RegMark className="size-4 shrink-0 text-ink" />
          <span className="truncate">PROOF · {SAMPLE_FILE}</span>
        </div>
        <ControlStrip className="hidden shrink-0 sm:flex" />
        <span className="shrink-0 rounded-[3px] bg-paper-2 px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-[0.1em] text-ink-2 sm:hidden">SAMPLE</span>
      </div>

      <div className="relative px-3 pb-6 pt-5 sm:px-5">
        {/* stamp + score sit on the sheet like a real proof */}
        <div className="pointer-events-none absolute right-4 top-3 z-10 sm:right-10 sm:top-3">
          <motion.div
            initial={reduce ? false : { opacity: 0, scale: 1.35, rotate: -14 }}
            animate={{ opacity: 1, scale: 1, rotate: 0 }}
            transition={{ delay: 0.55, duration: 0.45, ease }}
          >
            <VerdictStamp verdict={SAMPLE_SUMMARY.verdict} detail={`${SAMPLE_SUMMARY.blocker} BLOCKERS · ${SAMPLE_SUMMARY.warning} WARNINGS`} size="lg" className="bg-sheet/80 mix-blend-multiply" />
          </motion.div>
        </div>

        <div className="relative overflow-x-auto">
          <div className="relative min-w-[520px]" style={{ height: codeHeight }}>
            <ol className="font-mono text-[13px]">
              {SAMPLE_LINES.map((l, i) => {
                const fIndex = SAMPLE_FINDINGS.findIndex((f) => f.line === l.n);
                const marked = fIndex >= 0;
                const isActive = fIndex === active;
                return (
                  <li key={l.n} className="flex items-center" style={{ height: PITCH }}>
                    <span className="grid w-7 shrink-0 place-items-center">
                      {marked && (
                        <button
                          type="button"
                          onClick={() => setActive(fIndex)}
                          aria-pressed={isActive}
                          aria-label={`Show finding on line ${l.n}: ${SAMPLE_FINDINGS[fIndex]!.ruleId}`}
                          className="grid size-7 place-items-center rounded-full transition-transform hover:scale-110"
                        >
                          <SeverityMark severity="blocker" className={isActive ? "" : "opacity-45"} />
                        </button>
                      )}
                    </span>
                    <span className="w-8 shrink-0 pr-3 text-right text-ink-3 tabular">{l.n}</span>
                    <code
                      className={`relative flex-1 whitespace-pre rounded-[3px] px-2 leading-[26px] ${
                        isActive ? "bg-red-tint text-ink outline-2 -outline-offset-1 outline-red" : marked ? "text-ink" : "text-ink-2"
                      }`}
                      onClick={marked ? () => setActive(fIndex) : undefined}
                    >
                      {l.code}
                    </code>
                    {i === 0 && <span className="sr-only">Sample source file</span>}
                  </li>
                );
              })}
            </ol>
          </div>
        </div>

        {/* proofreader's leader, drawn in the gutter */}
        <svg
          className="pointer-events-none absolute left-3 top-5 hidden sm:left-5 sm:block"
          width="48"
          height={codeHeight + 40}
          aria-hidden
        >
          <motion.path
            key={active}
            d={leader}
            fill="none"
            stroke="var(--color-red)"
            strokeWidth="2"
            strokeLinecap="round"
            initial={reduce ? false : { pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 0.5, ease }}
          />
        </svg>

        {/* the finding note */}
        <div className="mt-4 sm:ml-11">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={active}
              initial={reduce ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduce ? undefined : { opacity: 0, y: -4 }}
              transition={{ duration: 0.25, ease }}
              className="rounded-[4px] border border-red bg-sheet p-4"
              aria-live="polite"
            >
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11.5px] font-semibold tracking-[0.04em]">
                <span className="text-red-text">{finding.ruleId}</span>
                <span className="text-ink-2">
                  {finding.severity} · {finding.confidence}
                </span>
                <span className="text-ink-2">
                  {SAMPLE_FILE}:{finding.line}
                </span>
                <span className="ml-auto rounded-[3px] bg-ink px-1.5 py-0.5 text-[10.5px] text-white">{finding.code}</span>
              </div>
              <p className="mt-2 text-[15px] leading-snug text-ink">{finding.message}</p>
              <p className="mt-1.5 text-[13.5px] leading-snug text-ink-2">
                <span className="font-medium text-ink">Fix:</span> {finding.fix}
              </p>
              <a
                href={finding.source}
                target="_blank"
                rel="noreferrer"
                className="mt-2 inline-flex items-center gap-1 text-[13px] font-medium text-violet hover:underline"
              >
                {finding.guideline} · Apple documentation <ArrowUpRight className="size-3.5" />
              </a>
            </motion.div>
          </AnimatePresence>
        </div>
      </div>

      <figcaption className="flex items-center justify-between border-t border-rule px-5 py-2.5 font-mono text-[10.5px] tracking-[0.06em] text-ink-2 sm:px-7">
        <span>SAMPLE DATA · npx shipcheck fixtures/ios-fail</span>
        <span className="tabular">
          SHIP SCORE <b className="text-red-text">{SAMPLE_SUMMARY.score}</b>/100
        </span>
      </figcaption>
    </figure>
  );
}
