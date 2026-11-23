/** node:zlib for the browser, on fflate (pure JS). Only what the scanner uses. */
import { gunzipSync as gunzip, inflateSync as inflateRaw, unzlibSync } from "fflate";
import { Buffer } from "buffer";

const u8 = (b: Uint8Array) => new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
export const constants = { Z_SYNC_FLUSH: 2 };
export function inflateRawSync(b: Uint8Array): Buffer {
  return Buffer.from(inflateRaw(u8(b)));
}
export function inflateSync(b: Uint8Array): Buffer {
  return Buffer.from(unzlibSync(u8(b)));
}
export function gunzipSync(b: Uint8Array): Buffer {
  return Buffer.from(gunzip(u8(b)));
}
export function deflateRawSync(): never {
  throw new Error("deflate isn't needed in the browser");
}
export default { constants, inflateRawSync, inflateSync, gunzipSync, deflateRawSync };
