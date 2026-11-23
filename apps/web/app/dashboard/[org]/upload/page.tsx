import type { Metadata } from "next";
import { getOrg } from "@/lib/data";
import { UploadDrop } from "@/components/dashboard/upload-drop";

export const metadata: Metadata = { title: "Upload a build" };

export default async function UploadPage({ params }: { params: Promise<{ org: string }> }) {
  const { org: slug } = await params;
  const org = await getOrg(slug);
  return (
    <main className="mx-auto max-w-[760px] px-4 py-10 sm:px-6">
      <h1 className="font-display text-[34px] font-extrabold leading-none tracking-[-0.03em]">Upload a build</h1>
      <p className="mt-3 text-[15.5px] text-ink-2">Scan a built .ipa, .apk, .aab, Mac app (.zip) or .pkg without setting up the CLI. It&rsquo;s checked in your browser, so the file never leaves your computer.</p>
      <div className="mt-10 px-6">
        <UploadDrop orgId={org.id} />
      </div>
    </main>
  );
}
