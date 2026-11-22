/**
 * Decoder for Android binary XML (AXML), the format AndroidManifest.xml is
 * compiled to inside an APK. Produces a small element tree.
 *
 * Format: chunks of { type u16, headerSize u16, size u32 }.
 *   0x0003 XML, 0x0001 STRING_POOL, 0x0180 RESOURCE_MAP,
 *   0x0100 START_NAMESPACE, 0x0101 END_NAMESPACE,
 *   0x0102 START_ELEMENT, 0x0103 END_ELEMENT, 0x0104 CDATA
 */

export type XmlNode = {
  tag: string;
  attrs: Record<string, string | number | boolean>;
  children: XmlNode[];
};

const RES_STRING_POOL = 0x0001;
const RES_XML = 0x0003;
const RES_XML_RESOURCE_MAP = 0x0180;
const RES_XML_START_ELEMENT = 0x0102;
const RES_XML_END_ELEMENT = 0x0103;

// Android attribute resource IDs → names, used when the string pool name is empty (obfuscated/minified manifests).
const ATTR_IDS: Record<number, string> = {
  0x01010003: "name",
  0x0101021b: "versionCode",
  0x0101021c: "versionName",
  0x0101020c: "minSdkVersion",
  0x01010270: "targetSdkVersion",
  0x01010024: "value",
  0x0101028e: "required",
  0x01010599: "foregroundServiceType",
  0x01010010: "exported",
  0x01010000: "theme",
};

function readStringPool(b: Buffer, start: number): string[] {
  const headerSize = b.readUInt16LE(start + 2);
  const stringCount = b.readUInt32LE(start + 8);
  const flags = b.readUInt32LE(start + 16);
  const stringsStart = b.readUInt32LE(start + 20);
  const utf8 = (flags & (1 << 8)) !== 0;
  const offsetsStart = start + headerSize;
  const out: string[] = [];
  for (let i = 0; i < stringCount; i++) {
    let p = start + stringsStart + b.readUInt32LE(offsetsStart + i * 4);
    if (utf8) {
      // utf16 length (1-2 bytes), then utf8 byte length (1-2 bytes)
      let n = b[p]!;
      p += n & 0x80 ? 2 : 1;
      let len = b[p]!;
      if (len & 0x80) {
        len = ((len & 0x7f) << 8) | b[p + 1]!;
        p += 2;
      } else p += 1;
      out.push(b.toString("utf8", p, p + len));
      void n;
    } else {
      let len = b.readUInt16LE(p);
      if (len & 0x8000) {
        len = ((len & 0x7fff) << 16) | b.readUInt16LE(p + 2);
        p += 4;
      } else p += 2;
      out.push(b.toString("utf16le", p, p + len * 2));
    }
  }
  return out;
}

function typedValue(b: Buffer, p: number, strings: string[]): string | number | boolean {
  // Res_value: size u16, res0 u8, dataType u8, data u32
  const dataType = b[p + 3]!;
  const data = b.readUInt32LE(p + 4);
  switch (dataType) {
    case 0x03: // string
      return strings[data] ?? "";
    case 0x10: // int dec
      return data | 0;
    case 0x11: // int hex
      return data >>> 0;
    case 0x12: // boolean
      return data !== 0;
    case 0x01: // reference
      return `@0x${data.toString(16).padStart(8, "0")}`;
    default:
      return data | 0;
  }
}

export function parseAxml(b: Buffer): XmlNode {
  if (b.readUInt16LE(0) !== RES_XML) throw new Error("Not an Android binary XML file");
  let strings: string[] = [];
  let resourceIds: number[] = [];
  const root: XmlNode = { tag: "#document", attrs: {}, children: [] };
  const stack: XmlNode[] = [root];

  let p = b.readUInt16LE(2);
  while (p + 8 <= b.length) {
    const type = b.readUInt16LE(p);
    const headerSize = b.readUInt16LE(p + 2);
    const size = b.readUInt32LE(p + 4);
    if (size === 0) break;

    if (type === RES_STRING_POOL) {
      strings = readStringPool(b, p);
    } else if (type === RES_XML_RESOURCE_MAP) {
      resourceIds = [];
      for (let q = p + headerSize; q < p + size; q += 4) resourceIds.push(b.readUInt32LE(q));
    } else if (type === RES_XML_START_ELEMENT) {
      // header(16) + ns u32, name u32, attrStart u16, attrSize u16, attrCount u16, idIndex, classIndex, styleIndex
      const ext = p + headerSize;
      const nameIdx = b.readUInt32LE(ext + 4);
      const attrStart = b.readUInt16LE(ext + 8);
      const attrSize = b.readUInt16LE(ext + 10);
      const attrCount = b.readUInt16LE(ext + 12);
      const node: XmlNode = { tag: strings[nameIdx] ?? "", attrs: {}, children: [] };
      for (let i = 0; i < attrCount; i++) {
        const a = ext + attrStart + i * attrSize;
        const attrNameIdx = b.readUInt32LE(a + 4);
        const rawValueIdx = b.readUInt32LE(a + 8);
        let attrName = strings[attrNameIdx] ?? "";
        if (!attrName && resourceIds[attrNameIdx] !== undefined) {
          attrName = ATTR_IDS[resourceIds[attrNameIdx]!] ?? `0x${resourceIds[attrNameIdx]!.toString(16)}`;
        }
        const value =
          rawValueIdx !== 0xffffffff && strings[rawValueIdx] !== undefined
            ? strings[rawValueIdx]!
            : typedValue(b, a + 12, strings);
        node.attrs[attrName] = value;
      }
      stack[stack.length - 1]!.children.push(node);
      stack.push(node);
    } else if (type === RES_XML_END_ELEMENT) {
      if (stack.length > 1) stack.pop();
    }
    p += size;
  }
  return root;
}
