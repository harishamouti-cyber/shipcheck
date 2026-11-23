/// <reference lib="webworker" />
/**
 * Web Worker: receives { id, file, distribution }, scans the file in this thread so the page stays
 * responsive, and posts back { id, reports } or { id, error }.
 */
import { scanBytes } from "./index.js";

type Req = { id: number; file: File; distribution?: "app-store" | "direct" };

self.onmessage = async (e: MessageEvent<Req>) => {
  const { id, file, distribution } = e.data;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const reports = scanBytes(bytes, file.name, { distribution });
    (self as unknown as Worker).postMessage({ id, reports });
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: (err as Error).message || String(err) });
  }
};
