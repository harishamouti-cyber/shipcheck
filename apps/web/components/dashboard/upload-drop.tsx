"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { FileUp, Loader2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Status = { kind: "idle" } | { kind: "uploading"; name: string; pct: number } | { kind: "scanning"; name: string } | { kind: "error"; message: string };

const MAX = 500 * 1024 * 1024;

export function UploadDrop({ orgId }: { orgId: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const busy = status.kind === "uploading" || status.kind === "scanning";

  function send(file: File) {
    const lower = file.name.toLowerCase();
    if (!lower.endsWith(".ipa") && !lower.endsWith(".apk"))
      return setStatus({ kind: "error", message: `${file.name} isn't an .ipa or .apk. (.aab support is coming; build a universal APK for now.)` });
    if (file.size > MAX) return setStatus({ kind: "error", message: "That file is larger than 500 MB." });

    // XHR, not fetch: it reports upload progress.
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/scans/binary?org=${encodeURIComponent(orgId)}`);
    xhr.setRequestHeader("content-type", "application/octet-stream");
    xhr.setRequestHeader("x-filename", encodeURIComponent(file.name));
    xhr.upload.onprogress = (e) => e.lengthComputable && setStatus({ kind: "uploading", name: file.name, pct: Math.round((e.loaded / e.total) * 100) });
    xhr.upload.onload = () => setStatus({ kind: "scanning", name: file.name });
    xhr.onerror = () => setStatus({ kind: "error", message: "The upload was interrupted. Check your connection and try again." });
    xhr.onload = () => {
      let body: { error?: string; scans?: { url: string }[] } = {};
      try {
        body = JSON.parse(xhr.responseText);
      } catch {}
      if (xhr.status === 201 && body.scans?.[0]) router.push(body.scans[0].url);
      else setStatus({ kind: "error", message: body.error ?? `Upload failed (${xhr.status}).` });
    };
    setStatus({ kind: "uploading", name: file.name, pct: 0 });
    xhr.send(file);
  }

  return (
    <div>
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
              {status.kind === "uploading" ? `Uploading… ${status.pct}%` : "Scanning on the server. The file is deleted as soon as this finishes."}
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
            <p className="mt-4 text-[18px] font-bold">Drop an .ipa or .apk here</p>
            <p className="mt-1 text-[14.5px] text-ink-2">Up to 500 MB. The app is added to this organization on its first scan.</p>
            <Button type="button" variant="outline" className="mt-6" onClick={() => input.current?.click()}>
              Choose a file
            </Button>
            <input
              ref={input}
              type="file"
              accept=".ipa,.apk"
              className="sr-only"
              aria-label="Choose an .ipa or .apk"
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
        Your build is written to a private temporary folder, scanned, and deleted before the results page opens. Only the findings are kept.
      </p>
    </div>
  );
}
