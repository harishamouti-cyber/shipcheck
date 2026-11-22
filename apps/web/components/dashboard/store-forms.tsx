"use client";
import { useActionState, useEffect, useRef, useState } from "react";
import { ArrowUpRight, FileCheck2, FileUp, KeyRound, Loader2, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { checkApple, connectApple, lookupAppleApp, saveAppPrivacy, uploadDataSafety, type StoreState } from "@/lib/store/actions";
import { cn } from "@/lib/utils";

function Notes({ state }: { state: StoreState }) {
  return (
    <>
      {state?.error && (
        <p role="alert" className="rounded-[6px] border border-red bg-red-tint px-3 py-2 text-[14px] text-red-text">
          {state.error}
        </p>
      )}
      {state?.ok && (
        <p role="status" className="rounded-[6px] border border-green bg-green-tint px-3 py-2 text-[14px] text-green-text">
          {state.ok}
        </p>
      )}
      {state?.warnings?.map((w) => (
        <p key={w} className="rounded-[6px] border border-amber bg-amber-tint px-3 py-2 text-[14px] text-amber-text">
          {w}
        </p>
      ))}
    </>
  );
}

/** A compact file picker that shows the chosen file's name. */
function FilePick({ name, accept, label, hint }: { name: string; accept: string; label: string; hint: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (ref.current && e.dataTransfer.files.length) {
          ref.current.files = e.dataTransfer.files;
          setFile(e.dataTransfer.files[0]!.name);
        }
      }}
      className={cn(
        "flex flex-wrap items-center gap-3 rounded-[6px] border border-dashed px-4 py-3 transition-colors",
        over ? "border-cyan bg-[#e6f6fc]" : file ? "border-ink bg-sheet" : "border-rule bg-paper",
      )}
    >
      {file ? <FileCheck2 className="size-5 shrink-0 text-green-text" /> : <FileUp className="size-5 shrink-0 text-ink-3" />}
      <div className="min-w-0 flex-1">
        <p className="truncate text-[14.5px] font-medium">{file ?? label}</p>
        <p className="text-[13px] text-ink-2">{file ? "Ready. Nothing is sent until you press the button." : hint}</p>
      </div>
      <Button type="button" variant="outline" size="sm" onClick={() => ref.current?.click()}>
        {file ? "Change" : "Choose file"}
      </Button>
      <input ref={ref} type="file" name={name} accept={accept} className="sr-only" aria-label={label} onChange={(e) => setFile(e.target.files?.[0]?.name ?? null)} />
    </div>
  );
}

export function ConnectAppleForm({ orgId, replacing }: { orgId: string; replacing?: boolean }) {
  const [state, action, pending] = useActionState<StoreState, FormData>(connectApple, undefined);
  const [paste, setPaste] = useState(false);
  return (
    <form action={action} className="space-y-4" autoComplete="off">
      <input type="hidden" name="orgId" value={orgId} />
      <div className="grid gap-4 sm:grid-cols-[1.6fr_1fr]">
        <div>
          <Label htmlFor="asc-issuer">Issuer ID</Label>
          <Input id="asc-issuer" name="issuerId" required spellCheck={false} placeholder="57246542-96fe-1a63-e053-0824d011072a" className="font-mono text-[13.5px]" />
        </div>
        <div>
          <Label htmlFor="asc-key">Key ID</Label>
          <Input id="asc-key" name="keyId" required spellCheck={false} maxLength={10} placeholder="2X9R4HXF34" className="font-mono text-[13.5px] uppercase" />
        </div>
      </div>
      <div>
        <div className="mb-1.5 flex items-baseline justify-between gap-3">
          <span className="text-sm font-medium">Private key (.p8)</span>
          <button type="button" onClick={() => setPaste((p) => !p)} className="text-[13px] font-medium text-violet hover:underline">
            {paste ? "Choose the file instead" : "Paste it instead"}
          </button>
        </div>
        {paste ? (
          <textarea
            name="privateKey"
            required
            rows={5}
            spellCheck={false}
            aria-label="Private key"
            placeholder={"-----BEGIN PRIVATE KEY-----\n…\n-----END PRIVATE KEY-----"}
            className="w-full rounded-[7px] border border-rule bg-sheet px-3 py-2 font-mono text-[12.5px] text-ink placeholder:text-ink-3 [-webkit-text-security:disc] focus:border-violet focus:shadow-[0_0_0_3px_rgba(91,63,217,.15)] focus:outline-none"
          />
        ) : (
          <FilePick key={state?.ok ?? "key"} name="keyFile" accept=".p8,text/plain" label="AuthKey_XXXXXXXXXX.p8" hint="The file App Store Connect let you download once." />
        )}
      </div>
      <Notes state={state} />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button type="submit" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : <KeyRound />}
          {replacing ? "Replace key" : "Check with Apple and connect"}
        </Button>
        <p className="text-[13px] text-ink-2">We make one read-only call to Apple first. Nothing is saved if Apple says no.</p>
      </div>
    </form>
  );
}

export function CheckAppleButton({ orgId, connectionId }: { orgId: string; connectionId: string }) {
  const [state, action, pending] = useActionState<StoreState, FormData>(checkApple, undefined);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="orgId" value={orgId} />
      <input type="hidden" name="connectionId" value={connectionId} />
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
        {pending && <Loader2 className="animate-spin" />}Check connection
      </Button>
      <Notes state={state} />
    </form>
  );
}

export function LookupAppleApp({ orgId, connectionId, bundleId }: { orgId: string; connectionId: string; bundleId: string }) {
  const [state, action, pending] = useActionState<StoreState, FormData>(lookupAppleApp, undefined);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="orgId" value={orgId} />
      <input type="hidden" name="connectionId" value={connectionId} />
      <input type="hidden" name="bundleId" value={bundleId} />
      {state?.app ? (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[14.5px]">
          <span>
            Found <b>{state.app.name}</b> <span className="font-mono text-[12.5px] text-ink-2">#{state.app.id}</span>
          </span>
          <a href={state.app.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-violet hover:underline">
            Open in App Store Connect <ArrowUpRight className="size-3.5" />
          </a>
          <span className="basis-full text-[13px] text-ink-2">Then choose App Privacy in the sidebar and tick the same types below.</span>
        </p>
      ) : (
        <Button type="submit" variant="outline" size="sm" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : <Search />}Find this app in App Store Connect
        </Button>
      )}
      {state?.error && <Notes state={{ error: state.error }} />}
    </form>
  );
}

type TypeOption = { key: string; label: string; category: string };

/** One category of the privacy label: a parent box (all / some / none) over its types. */
function Category({ name, types, picked, toggle, disabled }: { name: string; types: TypeOption[]; picked: Set<string>; toggle: (keys: string[], on: boolean) => void; disabled: boolean }) {
  const parent = useRef<HTMLInputElement>(null);
  const n = types.filter((t) => picked.has(t.key)).length;
  useEffect(() => {
    if (parent.current) parent.current.indeterminate = n > 0 && n < types.length;
  }, [n, types.length]);
  const single = types.length === 1;
  return (
    <fieldset className={cn("rounded-[6px] border bg-sheet p-3 transition-colors", n ? "border-ink" : "border-rule", disabled && "opacity-45")} disabled={disabled}>
      <legend className="sr-only">{name}</legend>
      <label className="flex cursor-pointer items-center gap-2.5 text-[14px] font-bold">
        <input
          ref={parent}
          type="checkbox"
          name={single ? "type" : undefined}
          value={single ? types[0]!.key : undefined}
          checked={n === types.length}
          onChange={(e) => toggle(types.map((t) => t.key), e.target.checked)}
          className="size-4 accent-[#5B3FD9]"
        />
        {name}
        {!single && <span className="ml-auto font-mono text-[11.5px] font-normal text-ink-3 tabular">{n}/{types.length}</span>}
      </label>
      {!single && (
        <div className="mt-2 grid gap-1.5 pl-6.5">
          {types.map((t) => (
            <label key={t.key} className="flex cursor-pointer items-center gap-2.5 text-[14px] text-ink">
              <input type="checkbox" name="type" value={t.key} checked={picked.has(t.key)} onChange={(e) => toggle([t.key], e.target.checked)} className="size-4 accent-[#5B3FD9]" />
              {t.label}
            </label>
          ))}
        </div>
      )}
    </fieldset>
  );
}

export function PrivacyLabelForm({ orgId, appId, types, initial }: { orgId: string; appId: string; types: TypeOption[]; initial: { collects: boolean; keys: string[] } | null }) {
  const [state, action, pending] = useActionState<StoreState, FormData>(saveAppPrivacy, undefined);
  const [none, setNone] = useState(initial ? !initial.collects : false);
  const [picked, setPicked] = useState(() => new Set(initial?.keys ?? []));
  const [upload, setUpload] = useState(false);
  const toggle = (keys: string[], on: boolean) =>
    setPicked((prev) => {
      const next = new Set(prev);
      for (const k of keys) on ? next.add(k) : next.delete(k);
      return next;
    });
  const categories = [...new Set(types.map((t) => t.category))];

  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="orgId" value={orgId} />
      <input type="hidden" name="appId" value={appId} />
      {upload ? (
        <FilePick key={state?.ok ?? "label"} name="labelFile" accept=".json,application/json" label="app-privacy.json" hint="ShipCheck's JSON, or the file fastlane's download_app_privacy_details_from_app_store writes." />
      ) : (
        <>
          <div role="radiogroup" aria-label="Does the label say the app collects data?" className="flex flex-wrap gap-2">
            {[
              { v: "collect", label: "Lists data types", on: !none },
              { v: "none", label: "Data Not Collected", on: none },
            ].map((o) => (
              <label key={o.v} className={cn("flex cursor-pointer items-center gap-2 rounded-[6px] border px-3 py-2 text-[14px] font-medium", o.on ? "border-ink bg-sheet" : "border-rule bg-paper text-ink-2")}>
                <input type="radio" name="collects" value={o.v} checked={o.on} onChange={() => setNone(o.v === "none")} className="accent-[#5B3FD9]" />
                {o.label}
              </label>
            ))}
          </div>
          <div className="grid items-start gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {categories.map((c) => (
              <Category key={c} name={c} types={types.filter((t) => t.category === c)} picked={picked} toggle={toggle} disabled={none} />
            ))}
          </div>
        </>
      )}
      <Notes state={state} />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button type="submit" disabled={pending}>
          {pending && <Loader2 className="animate-spin" />}Save label
        </Button>
        {!none || upload ? (
          <span className="font-mono text-[12.5px] text-ink-2 tabular">{upload ? "from file" : `${picked.size} selected`}</span>
        ) : null}
        <button type="button" onClick={() => setUpload((u) => !u)} className="text-[13.5px] font-medium text-violet hover:underline">
          {upload ? "Tick them instead" : "Upload a JSON file instead"}
        </button>
      </div>
    </form>
  );
}

export function DataSafetyUpload({ orgId, appId }: { orgId: string; appId: string }) {
  const [state, action, pending] = useActionState<StoreState, FormData>(uploadDataSafety, undefined);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="orgId" value={orgId} />
      <input type="hidden" name="appId" value={appId} />
      <FilePick key={state?.ok ?? "csv"} name="csv" accept=".csv,text/csv" label="data_safety_export.csv" hint="Play Console → App content → Data safety → Export to CSV." />
      <Notes state={state} />
      <Button type="submit" disabled={pending}>
        {pending && <Loader2 className="animate-spin" />}Read the form
      </Button>
    </form>
  );
}
