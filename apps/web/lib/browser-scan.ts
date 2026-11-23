"use client";
import type { ScanReport } from "@okayed/core";

/** Built files the in-browser scanner reads. */
export const BROWSER_SCAN_EXTS = [".ipa", ".apk", ".aab", ".zip", ".pkg"];

/**
 * Scan a build on this computer in a Web Worker (public/okayed-scanner.js, built from
 * packages/core). The file never leaves the browser; the caller sends only the reports.
 */
export function scanInBrowser(file: File, distribution?: "app-store" | "direct"): Promise<ScanReport[]> {
  return new Promise((resolve, reject) => {
    let worker: Worker;
    try {
      worker = new Worker("/okayed-scanner.js");
    } catch {
      return reject(new Error("This browser can't scan files. Try a current version of Chrome, Safari, Edge or Firefox."));
    }
    const done = () => worker.terminate();
    worker.onmessage = (e: MessageEvent<{ reports?: ScanReport[]; error?: string }>) => {
      done();
      if (e.data.reports) resolve(e.data.reports);
      else reject(new Error(e.data.error ?? "The scan failed."));
    };
    worker.onerror = (e) => {
      done();
      e.preventDefault();
      reject(new Error(/memory|allocation/i.test(e.message ?? "") ? "This file is too large to scan in this browser. Try a desktop browser, or the CLI: npx okayed <file>." : "The scan failed in this browser. Try again, or use the CLI: npx okayed <file>."));
    };
    worker.postMessage({ id: 1, file, distribution });
  });
}
