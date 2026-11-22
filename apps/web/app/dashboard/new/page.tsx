import type { Metadata } from "next";
import { CreateOrgForm } from "@/components/dashboard/forms";

export const metadata: Metadata = { title: "New organization" };

export default function NewOrgPage() {
  return (
    <main className="mx-auto max-w-[560px] px-4 py-16 sm:px-6">
      <h1 className="font-display text-[36px] font-extrabold leading-none tracking-[-0.03em]">New organization</h1>
      <div className="mt-8 rounded-[6px] border border-rule bg-sheet p-6">
        <CreateOrgForm />
      </div>
    </main>
  );
}
