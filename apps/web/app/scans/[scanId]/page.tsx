import { notFound, redirect } from "next/navigation";
import { scanPath } from "@/lib/data";

/** Short link printed by the CLI and Action: /scans/<id> → the scan in its organization. */
export default async function ScanLink({ params }: { params: Promise<{ scanId: string }> }) {
  const { scanId } = await params;
  const path = await scanPath(scanId);
  if (!path) notFound();
  redirect(path);
}
