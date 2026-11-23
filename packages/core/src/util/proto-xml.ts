/**
 * Decoder for the protobuf-encoded XML that Android App Bundles use for
 * base/manifest/AndroidManifest.xml (aapt2's "proto" format, message aapt.pb.XmlNode).
 *
 * Field numbers from AOSP frameworks/base/tools/aapt2/Resources.proto (checked 2026-11-23):
 *   XmlNode      { XmlElement element = 1; string text = 2; SourcePosition source = 3; }
 *   XmlElement   { repeated XmlNamespace namespace_declaration = 1; string namespace_uri = 2;
 *                  string name = 3; repeated XmlAttribute attribute = 4; repeated XmlNode child = 5; }
 *   XmlAttribute { string namespace_uri = 1; string name = 2; string value = 3; SourcePosition source = 4;
 *                  uint32 resource_id = 5; Item compiled_item = 6; }
 *   Item         { Reference ref = 1; String str = 2; RawString raw_str = 3; ... Primitive prim = 7; }
 *   Primitive    { int32 int_decimal_value = 6; uint32 int_hexadecimal_value = 7; bool boolean_value = 8; ... }
 *
 * No dependency on protobufjs or bundletool: only the handful of fields above are read.
 */
import type { XmlNode } from "./axml.js";

type Field = { no: number; wire: number; varint?: bigint; bytes?: Buffer };

function readVarint(b: Buffer, pos: number): [bigint, number] {
  let result = 0n;
  let shift = 0n;
  while (pos < b.length) {
    const byte = b[pos++]!;
    result |= BigInt(byte & 0x7f) << shift;
    if (!(byte & 0x80)) return [result, pos];
    shift += 7n;
    if (shift > 70n) break;
  }
  throw new Error("Malformed protobuf varint");
}

export function readFields(b: Buffer): Field[] {
  const out: Field[] = [];
  let pos = 0;
  while (pos < b.length) {
    const [key, p1] = readVarint(b, pos);
    pos = p1;
    const no = Number(key >> 3n);
    const wire = Number(key & 7n);
    if (wire === 0) {
      const [v, p2] = readVarint(b, pos);
      out.push({ no, wire, varint: v });
      pos = p2;
    } else if (wire === 2) {
      const [len, p2] = readVarint(b, pos);
      const end = p2 + Number(len);
      if (end > b.length) throw new Error("Malformed protobuf: length past end");
      out.push({ no, wire, bytes: b.subarray(p2, end) });
      pos = end;
    } else if (wire === 1) {
      pos += 8;
    } else if (wire === 5) {
      pos += 4;
    } else {
      throw new Error(`Unsupported protobuf wire type ${wire}`);
    }
  }
  return out;
}

const str = (f?: Field) => (f?.bytes ? f.bytes.toString("utf8") : undefined);

/** Interpreted value of an attribute: number / boolean from compiled_item.prim, else the source string. */
function attrValue(fields: Field[]): string | number | boolean {
  const raw = str(fields.find((f) => f.no === 3)) ?? "";
  const item = fields.find((f) => f.no === 6)?.bytes;
  if (item) {
    const itemFields = readFields(item);
    const prim = itemFields.find((f) => f.no === 7)?.bytes;
    if (prim) {
      for (const p of readFields(prim)) {
        if (p.no === 6 && p.varint !== undefined) return Number(BigInt.asIntN(32, p.varint));
        if (p.no === 7 && p.varint !== undefined) return Number(BigInt.asUintN(32, p.varint));
        if (p.no === 8 && p.varint !== undefined) return p.varint !== 0n;
      }
    }
    const s = itemFields.find((f) => f.no === 2 || f.no === 3)?.bytes;
    if (s && !raw) return str(readFields(s).find((f) => f.no === 1)) ?? "";
  }
  return raw;
}

function element(b: Buffer, depth: number): XmlNode {
  if (depth > 64) throw new Error("Manifest nesting too deep");
  const fields = readFields(b);
  const node: XmlNode = { tag: str(fields.find((f) => f.no === 3)) ?? "", attrs: {}, children: [] };
  for (const f of fields) {
    if (f.no === 4 && f.bytes) {
      const af = readFields(f.bytes);
      const name = str(af.find((x) => x.no === 2));
      if (name) node.attrs[name] = attrValue(af);
    } else if (f.no === 5 && f.bytes) {
      const child = xmlNode(f.bytes, depth + 1);
      if (child) node.children.push(child);
    }
  }
  return node;
}

function xmlNode(b: Buffer, depth: number): XmlNode | undefined {
  const el = readFields(b).find((f) => f.no === 1)?.bytes;
  return el ? element(el, depth) : undefined;
}

/** Decode a proto XML document into the same tree shape the binary-XML (APK) decoder returns. */
export function parseProtoXml(buf: Buffer): XmlNode {
  const root = xmlNode(buf, 0);
  if (!root?.tag) throw new Error("Not a protobuf XML document");
  return { tag: "#document", attrs: {}, children: [root] };
}
