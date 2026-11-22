import plist from "plist";
import bplist from "bplist-parser";

/** Parse an XML or binary property list into a plain object. Returns undefined if it can't be parsed. */
export function parsePlist(buf: Buffer): Record<string, unknown> | undefined {
  try {
    if (buf.subarray(0, 6).toString("ascii") === "bplist") {
      const out = bplist.parseBuffer(buf);
      const v = Array.isArray(out) ? out[0] : out;
      return isRecord(v) ? v : undefined;
    }
    const v = plist.parse(buf.toString("utf8"));
    return isRecord(v) ? v : undefined;
  } catch {
    return undefined;
  }
}

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Find the 1-based line of a `<key>NAME</key>` in XML plist text, for evidence. */
export function plistKeyLine(text: string, key: string): number | undefined {
  const idx = text.indexOf(`<key>${key}</key>`);
  if (idx < 0) return undefined;
  return text.slice(0, idx).split("\n").length;
}
