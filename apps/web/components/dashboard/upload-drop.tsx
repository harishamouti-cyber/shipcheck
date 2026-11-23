"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { FileUp, Loader2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { scanInBrowser } from "@/lib/browser-scan";

type Status = { kind: "idle" } | { kind: "uploading"; name: string; pct: number } | { kind: "scanning"; name: string } | { kind: "error"; message: string };

const MAX = 500 * 1024 * 1024;
const EXTS = [".ipa", ".apk", ".aab", ".zip", ".pkg"];

type Distribution = "auto" | "app-store" | "direct";
const DISTRIBUTIONS: { value: Distribution; label: string; hint: string }[] = [
  { value: "auto", label: "Detect", hint: "From the signing certificate: Developer ID means outside the store." },
  { value: "app-store", label: "Mac App Store", hint: "Sandbox, no self-updaters, App Review rules." },
  { value: "direct", label: "Outside the store", hint: "Developer ID signing, Hardened Runtime and notarization." },
];

export function UploadDrop({ orgId }: { orgId: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [distribution, setDistribution] = useState<Distribution>("auto");
  const busy = status.kind === "uploading" || status.kind === "scanning";

  async function send(file: File) {
    const lower = file.name.toLowerCase();
    if (!EXTS.some((ext) => lower.endsWith(ext)))
      return setStatus({ kind: "error", message: `${file.name} isn't an .ipa, .apk, .aab, zipped Mac app or .pkg file. For a Mac .app, right-click it and choose Compress first.` });
    if (file.size > MAX) return setStatus({ kind: "error", message: "That file is larger than 500 MB." });

    // The build is checked here, in a background worker: the file itself never leaves this computer.
    setStatus({ kind: "scanning", name: file.name });
    let reports;
    try {
      const mac = lower.endsWith(".zip") || lower.endsWith(".pkg");
      reports = await scanInBrowser(file, mac && distribution !== "auto" ? distribution : undefined);
    } catch (e) {
      return setStatus({ kind: "error", message: `Could not read ${file.name}: ${(e as Error).message}` });
    }
    setStatus({ kind: "uploading", name: file.name, pct: 100 });
    try {
      const res = await fetch(`/api/scans/report?org=${encodeURIComponent(orgId)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reports }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string; scans?: { url: string }[] };
      if (res.status === 201 && body.scans?.[0]) router.push(body.scans[0].url);
      else setStatus({ kind: "error", message: body.error ?? `Saving the results failed (${res.status}).` });
    } catch {
      setStatus({ kind: "error", message: "Couldn't reach the dashboard to save the results. Check your connection and try again." });
    }
  }

  return (
    <div>
      <fieldset className="mb-5" disabled={busy}>
        <legend className="text-[14px] font-bold">Mac apps: where will you ship it?</legend>
        <div className="mt-2 grid grid-cols-3 overflow-hidden rounded-[2px] border border-ink" role="radiogroup">
          {DISTRIBUTIONS.map((d, i) => (
            <label
              key={d.value}
              className={cn(
                "flex min-h-11 cursor-pointer items-center justify-center px-2 py-2 text-center text-[13.5px] font-bold leading-tight transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-cyan sm:text-[14px]",
                i > 0 && "border-l border-ink",
                distribution === d.value ? "bg-ink text-paper" : "bg-sheet text-ink hover:bg-paper-2",
              )}
            >
              <input type="radio" name="distribution" value={d.value} checked={distribution === d.value} onChange={() => setDistribution(d.value)} className="sr-only" />
              {d.label}
            </label>
          ))}
        </div>
        <p className="mt-2 text-[13.5px] text-ink-2">{DISTRIBUTIONS.find((d) => d.value === distribution)!.hint} Ignored for iPhone and Android builds.</p>
      </fieldset>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!busy) setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const f = e.dataTransfer.files[0];
          if (f && !busy) send(f);
        }}
        className={cn(
          "crop-marks relative flex min-h-[300px] flex-col items-center justify-center rounded-[2px] border-2 border-dashed bg-sheet px-6 py-12 text-center transition-colors",
          over ? "border-cyan bg-[#e6f6fc]" : "border-rule",
        )}
      >
        {status.kind === "uploading" || status.kind === "scanning" ? (
          <div className="w-full max-w-sm" role="status" aria-live="polite">
            <Loader2 className="mx-auto size-7 animate-spin text-ink-2" />
            <p className="mt-4 truncate text-[16px] font-bold">{status.name}</p>
            <p className="mt-1 text-[14.5px] text-ink-2">
              {status.kind === "uploading" ? "Saving the results…" : "Checking it on this computer. The file isn't uploaded."}
            </p>
            <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-paper-2">
              <div
                className={cn("h-full bg-cyan transition-[width] duration-200", status.kind === "scanning" && "animate-pulse")}
                style={{ width: status.kind === "uploading" ? `${status.pct}%` : "100%" }}
              />
            </div>
          </div>
        ) : (
          <>
            <FileUp className="size-8 text-ink-3" />
            <p className="mt-4 text-[18px] font-bold">Drop an .ipa, .apk, .aab, zipped Mac app or .pkg here</p>
            <p className="mt-1 text-[14.5px] text-ink-2">Up to 500 MB. For a Mac .app, right-click it and choose Compress. The app is added to this organization on its first scan.</p>
            <Button type="button" variant="outline" className="mt-6" onClick={() => input.current?.click()}>
              Choose a file
            </Button>
            <input
              ref={input}
              type="file"
              accept=".ipa,.apk,.aab,.zip,.pkg"
              className="sr-only"
              aria-label="Choose an .ipa, .apk, .aab, zipped Mac app or .pkg file"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) send(f);
                e.target.value = "";
              }}
            />
          </>
        )}
      </div>
      {status.kind === "error" && (
        <p role="alert" className="mt-4 rounded-[6px] border border-red bg-red-tint px-3 py-2 text-[14px] text-red-text">
          {status.message}
        </p>
      )}
      <p className="mt-5 flex items-start gap-2 text-[14px] text-ink-2">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-green-text" />
        Your build is checked right here in your browser and never leaves your computer. Only the results are saved to the dashboard.
      </p>
    </div>
  );
}
