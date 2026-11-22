import { createWriteStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { parseInput, runRules, type ScanReport } from "@shipcheck/core";

export const MAX_BINARY_BYTES = 500 * 1024 * 1024;

export class BinaryScanError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** Which archive this upload is, from its file name. */
export function binaryKind(filename: string): "ipa" | "apk" | null {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".ipa")) return "ipa";
  if (lower.endsWith(".apk")) return "apk";
  return null;
}

/**
 * Stream an uploaded .ipa/.apk to a private temp folder, scan it, and delete it.
 * The binary never outlives this call: it is removed in `finally`, whether the scan
 * succeeds, fails, or the upload is cut off (spec §12: keep only findings).
 */
export async function scanUploadedBinary(
  body: ReadableStream<Uint8Array> | null,
  filename: string,
  opts: { maxBytes?: number; onDeleted?: (path: string) => void } = {},
): Promise<ScanReport[]> {
  const kind = binaryKind(filename);
  if (!kind) throw new BinaryScanError("Upload an .ipa or .apk file. (.aab support is coming; build a universal APK for now.)", 415);
  if (!body) throw new BinaryScanError("The upload was empty.", 400);
  const max = opts.maxBytes ?? MAX_BINARY_BYTES;

  const dir = await mkdtemp(join(tmpdir(), "shipcheck-upload-"));
  // Fixed name: the user's file name never touches the filesystem path.
  const path = join(dir, `upload.${kind}`);
  try {
    let seen = 0;
    const limit = new Transform({
      transform(chunk: Buffer, _enc, done) {
        seen += chunk.length;
        if (seen > max) return done(new BinaryScanError(`File is larger than ${Math.round(max / 1024 / 1024)} MB.`, 413));
        done(null, chunk);
      },
    });
    await pipeline(Readable.fromWeb(body as import("node:stream/web").ReadableStream<Uint8Array>), limit, createWriteStream(path, { mode: 0o600 }));
    if (seen === 0) throw new BinaryScanError("The upload was empty.", 400);

    try {
      return parseInput(path).map((facts) => {
        const report = runRules(facts);
        return { ...report, facts: { ...report.facts, root: filename.slice(0, 200) } };
      });
    } catch (e) {
      throw new BinaryScanError(`Could not read this ${kind.toUpperCase()}: ${(e as Error).message}`, 422);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
    opts.onDeleted?.(path);
  }
}
