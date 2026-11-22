"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, MessageSquareReply, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label, Select } from "@/components/ui/input";
import { CodeBlock } from "@/components/dashboard/explain";

const textarea =
  "w-full rounded-[7px] border border-rule bg-sheet px-3 py-2.5 text-[14.5px] leading-relaxed text-ink placeholder:text-ink-3 hover:border-ink-3 focus:border-violet focus:shadow-[0_0_0_3px_rgba(91,63,217,.15)] focus:outline-none";

function Problem({ message, code }: { message: string; code?: string }) {
  const soft = code === "limit" || code === "not_configured";
  return (
    <p role="alert" className={`rounded-[6px] border px-3 py-2 text-[14px] ${soft ? "border-amber bg-amber-tint text-amber-text" : "border-red bg-red-tint text-red-text"}`}>
      {message}
    </p>
  );
}

export function PasteRejection({ orgId, slug, apps }: { orgId: string; slug: string; apps: { id: string; name: string; platform: string }[] }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [appId, setAppId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; code?: string } | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/ai/rejections", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ orgId, text, appId: appId || undefined }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError({ message: body.error ?? `Request failed (${res.status}).`, code: body.code });
        setBusy(false);
        return;
      }
      router.push(`/dashboard/${slug}/rejections/${body.id}`);
    } catch {
      setError({ message: "Couldn't reach ShipCheck. Check your connection and try again." });
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div>
        <Label htmlFor="rejection-text">Rejection message</Label>
        <textarea
          id="rejection-text"
          required
          rows={10}
          minLength={40}
          maxLength={20000}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={"Paste the message from App Store Connect's Resolution Center or the Google Play policy email.\n\nGuideline 5.1.1 - Legal - Privacy - Data Collection and Storage\n…"}
          className={textarea}
        />
      </div>
      {apps.length > 0 && (
        <div className="sm:w-80">
          <Label htmlFor="rejection-app">App (optional)</Label>
          <Select id="rejection-app" value={appId} onChange={(e) => setAppId(e.target.value)}>
            <option value="">Not linked to an app</option>
            {apps.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
        </div>
      )}
      {error && <Problem {...error} />}
      <div className="flex flex-wrap items-center gap-4">
        <Button type="submit" disabled={busy || text.trim().length < 40}>
          {busy && <Loader2 className="animate-spin" />}
          {busy ? "Reading the rejection…" : "Break it down"}
        </Button>
        <p className="flex items-start gap-1.5 text-[13px] text-ink-2">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-green-text" />
          Names, emails, phone numbers and IDs are removed before anything is sent or saved. The original message isn&apos;t stored.
        </p>
      </div>
    </form>
  );
}

export function ReplyDrafter({ rejectionId, initialReply }: { rejectionId: string; initialReply: string | null }) {
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [reply, setReply] = useState<{ reply: string; checklist: string[]; demo: boolean } | null>(
    initialReply ? { reply: initialReply, checklist: [], demo: false } : null,
  );
  const [error, setError] = useState<{ message: string; code?: string } | null>(null);

  async function draft(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/ai/rejections/${rejectionId}/reply`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ notes }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) setError({ message: body.error ?? `Request failed (${res.status}).`, code: body.code });
      else setReply({ ...body.value, demo: body.provider === "demo" });
    } catch {
      setError({ message: "Couldn't reach ShipCheck. Check your connection and try again." });
    }
    setBusy(false);
  }

  return (
    <div className="space-y-4">
      <form onSubmit={draft} className="space-y-3">
        <div>
          <Label htmlFor="reply-notes">What did you change?</Label>
          <textarea
            id="reply-notes"
            rows={4}
            maxLength={2000}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Rewrote the camera purpose string to explain receipt scanning. Build 2.4.1 is uploaded."
            className={textarea}
          />
          <p className="mt-1.5 text-[13px] text-ink-3">The draft only claims changes you list here. Leave it empty to get placeholders.</p>
        </div>
        {error && <Problem {...error} />}
        <Button type="submit" variant={reply ? "outline" : "ink"} disabled={busy}>
          {busy ? <Loader2 className="animate-spin" /> : <MessageSquareReply />}
          {reply ? "Draft again" : "Draft a reply"}
        </Button>
      </form>
      {reply && (
        <div className="space-y-3">
          {reply.demo && <span className="inline-block rounded-[4px] bg-violet px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-[0.08em] text-white">DEMO DRAFT</span>}
          <CodeBlock code={reply.reply} file="Reply for App Review" prose />
          {reply.checklist.length > 0 && (
            <div className="rounded-[6px] border border-amber bg-amber-tint p-3">
              <p className="text-[13.5px] font-bold text-amber-text">Before you send</p>
              <ul className="mt-1.5 list-disc space-y-1 pl-5 text-[13.5px] text-ink">
                {reply.checklist.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
