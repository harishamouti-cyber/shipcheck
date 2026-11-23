"use client";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Opens the browser's print dialog, where "Save as PDF" makes the client copy. */
export function PrintButton() {
  return (
    <Button type="button" onClick={() => window.print()}>
      <Printer /> Print or save as PDF
    </Button>
  );
}
