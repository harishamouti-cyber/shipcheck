"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ClipboardPaste, Link2, Loader2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";

const textarea =
  "w-full rounded-[7px] border border-rule bg-sheet px-3 py-2.5 text-[14.5px] leading-relaxed text-ink placeholder:text-ink-3 hover:border-ink-3 focus:border-violet focus:shadow-[0_0_0_3px_rgba(91,63,217,.15)] focus:outline-none";

export function ImportForm() {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [text, setText] = useState("");
  const [showPaste, setShowPaste] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; soft: boolean } | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/import", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url, text: showPaste && text.trim() ? text : undefined }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (body.manual) setShowPaste(true);
        setError({ message: body.error ?? `Request failed (${res.status}).`, soft: Boolean(body.manual) || body.code === "not_configured" });
        setBusy(false);
        return;
      }
      router.push(`/admin/rejections/${body.id}`);
    } catch {
      setError({ message: "Couldn't reach ShipCheck. Check your connection and try again.", soft: false });
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      <div>
        <Label htmlFor="story-url">Link to the story</Label>
        <div className="relative">
          <Link2 className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-3" />
          <Input
            id="story-url"
            type="url"
            inputMode="url"
            required
            maxLength={2000}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://developer.apple.com/forums/thread/…"
            className="pl-9 font-mono text-[14px]"
          />
        </div>
        <p className="mt-1.5 text-[13px] text-ink-3">Apple Developer Forums, a blog post, a fastlane GitHub issue… Reddit and X can&apos;t be read automatically; paste the text for those.</p>
      </div>

      {showPaste ? (
        <div>
          <Label htmlFor="story-text">Story text</Label>
          <textarea
            id="story-text"
            rows={9}
            maxLength={20000}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Paste the post and the useful replies. It's only used to write our summary and is never stored."
            className={textarea}
          />
        </div>
      ) : (
        <button type="button" onClick={() => setShowPaste(true)} className="inline-flex items-center gap-1.5 text-[13.5px] font-medium text-violet hover:underline">
          <ClipboardPaste className="size-4" /> Paste the text instead
        </button>
      )}

      {error && (
        <p role="alert" className={`rounded-[6px] border px-3 py-2 text-[14px] ${error.soft ? "border-amber bg-amber-tint text-amber-text" : "border-red bg-red-tint text-red-text"}`}>
          {error.message}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-4">
        <Button type="submit" disabled={busy || !url.trim()}>
          {busy && <Loader2 className="animate-spin" />}
          {busy ? "Reading and summarising…" : "Add to the review queue"}
        </Button>
        <p className="flex items-start gap-1.5 text-[13px] text-ink-2">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-green-text" />
          We store our own paraphrase and the link, never the story&apos;s text.
        </p>
      </div>
    </form>
  );
}
