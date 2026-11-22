"use client";
import { useActionState, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/input";
import { CopyCommand } from "@/components/copy-command";
import { addMember, createApiToken, createApp, createOrganization, type FormState } from "@/lib/actions";

function ErrorNote({ state }: { state: FormState }) {
  if (!state?.error) return null;
  return (
    <p role="alert" className="rounded-[6px] border border-red bg-red-tint px-3 py-2 text-[14px] text-red-text">
      {state.error}
    </p>
  );
}

export function CreateOrgForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(createOrganization, undefined);
  const [name, setName] = useState("");
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  return (
    <form action={action} className="space-y-4">
      <div>
        <Label htmlFor="org-name">Organization name</Label>
        <Input id="org-name" name="name" required maxLength={80} placeholder="Northwind Studio" value={name} onChange={(e) => setName(e.target.value)} />
        <p className="mt-1.5 font-mono text-[12.5px] text-ink-3">/dashboard/{slug || "your-org"}</p>
      </div>
      <input type="hidden" name="slug" value={slug} />
      <ErrorNote state={state} />
      <Button type="submit" disabled={pending}>
        {pending && <Loader2 className="animate-spin" />}Create organization
      </Button>
    </form>
  );
}

export function CreateAppForm({ orgId, orgSlug }: { orgId: string; orgSlug: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(createApp, undefined);
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-[1.2fr_0.8fr_1.4fr_auto] sm:items-end">
      <input type="hidden" name="orgId" value={orgId} />
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <div>
        <Label htmlFor="app-name">App name</Label>
        <Input id="app-name" name="name" required maxLength={120} placeholder="Acme Receipts" />
      </div>
      <div>
        <Label htmlFor="app-platform">Platform</Label>
        <Select id="app-platform" name="platform" defaultValue="ios">
          <option value="ios">iOS</option>
          <option value="android">Android</option>
          <option value="macos">macOS</option>
        </Select>
      </div>
      <div>
        <Label htmlFor="app-bundle">Bundle ID / application ID</Label>
        <Input id="app-bundle" name="bundleId" required placeholder="com.acme.receipts" className="font-mono text-[14px]" />
      </div>
      <Button type="submit" disabled={pending}>
        {pending && <Loader2 className="animate-spin" />}Add app
      </Button>
      <div className="sm:col-span-4">
        <ErrorNote state={state} />
      </div>
    </form>
  );
}

export function CreateTokenForm({ orgId, apiUrl }: { orgId: string; apiUrl: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(createApiToken, undefined);
  return (
    <div className="space-y-4">
      <form action={action} className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <input type="hidden" name="orgId" value={orgId} />
        <div className="flex-1">
          <Label htmlFor="token-name">Token name</Label>
          <Input id="token-name" name="name" maxLength={80} placeholder="GitHub Actions" />
        </div>
        <Button type="submit" disabled={pending}>
          {pending && <Loader2 className="animate-spin" />}Create token
        </Button>
      </form>
      <ErrorNote state={state} />
      {state?.token && (
        <div className="space-y-3 rounded-[6px] border border-violet bg-[#f1eefc] p-4" role="status">
          <p className="text-[14px] font-medium text-ink">
            Copy this token now. It won&apos;t be shown again; ShipCheck only keeps a hash of it.
          </p>
          <CopyCommand command={state.token} tone="sheet" />
          <p className="text-[14px] text-ink-2">Upload a scan from your project folder:</p>
          <CopyCommand
            tone="sheet"
            command={`SHIPCHECK_TOKEN=${state.token} SHIPCHECK_API_URL=${apiUrl} npx shipcheck . --upload`}
          />
        </div>
      )}
    </div>
  );
}

export function AddMemberForm({ orgId, canAddOwner }: { orgId: string; canAddOwner: boolean }) {
  const [state, action, pending] = useActionState<FormState, FormData>(addMember, undefined);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="orgId" value={orgId} />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="flex-1">
          <Label htmlFor="member-email">Email</Label>
          <Input id="member-email" name="email" type="email" required placeholder="teammate@studio.com" />
        </div>
        <div className="sm:w-36">
          <Label htmlFor="member-role">Role</Label>
          <Select id="member-role" name="role" defaultValue="member">
            <option value="member">Member</option>
            <option value="admin">Admin</option>
            {canAddOwner && <option value="owner">Owner</option>}
          </Select>
        </div>
        <Button type="submit" variant="outline" disabled={pending}>
          {pending && <Loader2 className="animate-spin" />}Add member
        </Button>
      </div>
      <p className="text-[13px] text-ink-3">They need a ShipCheck account first.</p>
      <ErrorNote state={state} />
      {state?.ok && <p className="text-[14px] text-green-text">{state.ok}</p>}
    </form>
  );
}
