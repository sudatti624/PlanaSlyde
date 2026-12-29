/**
 * Turns WOFF2 files into plain OpenType fonts, as described by the W3C
 * (https://www.w3.org/TR/WOFF2/). The usual decoder needs `eval`, which the security
 * policy of the application does not allow.
 */

/** Undoes the general compression, which is Brotli. */
export type Unpack = (data: Uint8Array, size: number) => Uint8Array;

/** The names that a file may give by number. */
const TAGS = "cmap head hhea hmtx maxp name OS/2 post cvt fpgm glyf loca prep CFF VORG EBDT EBLC gasp hdmx kern LTSH PCLT VDMX vhea vmtx BASE GDEF GPOS GSUB EBSC JSTF MATH CBDT CBLC COLR CPAL SVG sbix acnt avar bdat bloc bsln cvar fdsc feat fmtx fvar gvar hsty just lcar mort morx opbd prop trak Zapf Silf Glat Gloc Feat Sill"
  .split(" ").map((t) => t.padEnd(4));
const HEADER = 48;
const MAX_SIZE = 64 * 1024 * 1024;

class Reader {
  private readonly view: DataView;
  constructor(readonly data: Uint8Array, public at = 0) {
    this.view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  }
  u8(): number {
    return this.view.getUint8(this.at++);
  }
  u16(): number {
    this.at += 2;
    return this.view.getUint16(this.at - 2);
  }
  i16(): number {
    this.at += 2;
    return this.view.getInt16(this.at - 2);
  }
  u32(): number {
    this.at += 4;
    return this.view.getUint32(this.at - 4);
  }
  bytes(length: number): Uint8Array {
    if (length < 0 || this.at + length > this.data.length) throw new RangeError("The font is cut off");
    this.at += length;
    return this.data.subarray(this.at - length, this.at);
  }
  /** Seven bits per byte. */
  base128(): number {
    let value = 0;
    for (let i = 0; i < 5; i++) {
      const byte = this.u8();
      value = value * 128 + (byte & 0x7f);
      if (byte < 128) return value;
    }
    throw new RangeError("The font has a bad number");
  }
  /** One byte for most numbers, and up to three for others. */
  short(): number {
    const code = this.u8();
    if (code === 253) return this.u16();
    if (code === 254) return this.u8() + 506;
    return code === 255 ? this.u8() + 253 : code;
  }
}

class Writer {
  private data = new Uint8Array(1 << 16);
  length = 0;
  private room(size: number): number {
    if (this.length + size > MAX_SIZE) throw new RangeError("The font is too large");
    if (this.length + size > this.data.length) {
      const larger = new Uint8Array(Math.max(this.data.length * 2, this.length + size));
      larger.set(this.data);
      this.data = larger;
    }
    this.length += size;
    return this.length - size;
  }
  u8(v: number): void {
    const at = this.room(1);
    this.data[at] = v;
  }
  u16(v: number): void {
    const at = this.room(2);
    this.data[at] = v >> 8;
    this.data[at + 1] = v;
  }
  u32(v: number): void {
    this.u16(v >>> 16);
    this.u16(v & 0xffff);
  }
  bytes(v: Uint8Array): void {
    const at = this.room(v.length);
    this.data.set(v, at);
  }
  align(): void {
    while (this.length % 4 !== 0) this.u8(0);
  }
  done(): Uint8Array {
    return this.data.slice(0, this.length);
  }
}

export function readWoff2(file: Uint8Array, unpack: Unpack): Uint8Array {
  const head = new Reader(file);
  if (head.u32() !== 0x774f4632) throw new Error("Not a WOFF2 file");
  const flavor = head.u32();
  if (flavor === 0x74746366) throw new Error("Collections are not supported");
  head.at = 12;
  const count = head.u16();
  head.at = 20;
  const packed = head.u32();
  head.at = HEADER;
  const entries = Array.from({ length: count }, () => {
    const flags = head.u8();
    const tag = (flags & 63) === 63 ? String.fromCharCode(...head.bytes(4)) : (TAGS[flags & 63] ?? "");
    const version = flags >> 6;
    const size = head.base128();
    const changed = tag === "glyf" || tag === "loca" ? version === 0 : version !== 0;
    return { tag, changed, stored: changed ? head.base128() : size };
  });
  const total = entries.reduce((n, e) => n + e.stored, 0);
  if (total > MAX_SIZE) throw new RangeError("The font is too large");
  const body = new Reader(unpack(head.bytes(packed), total));
  const stored = new Map(entries.map((e) => [e.tag, { ...e, data: body.bytes(e.stored) }]));
  const tables = new Map([...stored].map(([tag, e]) => [tag, e.data]));

  const glyf = stored.get("glyf");
  let left: number[] = [];
  if (glyf?.changed) {
    const glyphs = readGlyphs(glyf.data);
    ({ left } = glyphs);
    tables.set("glyf", glyphs.glyf);
    tables.set("loca", glyphs.loca);
    const old = tables.get("head");
    if (!old) throw new Error("The font has no head");
    const fresh = old.slice();
    // The places of the glyphs are written with four bytes each.
    fresh[51] = 1;
    tables.set("head", fresh);
  }
  const hmtx = stored.get("hmtx");
  const hhea = tables.get("hhea");
  if (hmtx?.changed && hhea) tables.set("hmtx", readWidths(hmtx.data, new Reader(hhea, 34).u16(), left));
  return assemble(flavor, tables);
}

function assemble(flavor: number, tables: ReadonlyMap<string, Uint8Array>): Uint8Array {
  const out = new Writer();
  const list = [...tables].sort(([a], [b]) => (a < b ? -1 : 1));
  const power = Math.floor(Math.log2(Math.max(1, list.length)));
  out.u32(flavor);
  for (const v of [list.length, 16 << power, power, list.length * 16 - (16 << power)]) out.u16(v);
  let offset = 12 + list.length * 16;
  for (const [tag, data] of list) {
    for (const c of tag) out.u8(c.charCodeAt(0));
    // Checksums are not needed for reading.
    out.u32(0);
    out.u32(offset);
    out.u32(data.length);
    offset += Math.ceil(data.length / 4) * 4;
  }
  for (const [, data] of list) {
    out.bytes(data);
    out.align();
  }
  return out.done();
}

/** Outlines are stored by kind of value instead of by glyph. `left` is the smallest x of each glyph. */
function readGlyphs(data: Uint8Array): { glyf: Uint8Array; loca: Uint8Array; left: number[] } {
  const head = new Reader(data);
  head.at = 2;
  const options = head.u16();
  const count = head.u16();
  head.at = 8;
  const sizes = Array.from({ length: 7 }, () => head.u32());
  const next = (size = 0) => new Reader(head.bytes(size));
  const [contours, points, flags, triplets, composites] = [next(sizes[0]), next(sizes[1]), next(sizes[2]), next(sizes[3]), next(sizes[4])];
  const boxes = next(sizes[5]);
  const instructions = next(sizes[6]);
  const boxed = boxes.bytes(4 * Math.floor((count + 31) / 32));
  const overlaps = (options & 1) !== 0 ? head.bytes(Math.floor((count + 7) / 8)) : null;
  const bit = (bits: Uint8Array | null, i: number) => (((bits?.[i >> 3] ?? 0) >> (7 - (i & 7))) & 1) === 1;

  const [glyf, loca] = [new Writer(), new Writer()];
  const left: number[] = [];
  for (let i = 0; i < count; i++) {
    loca.u32(glyf.length);
    const own = contours.i16();
    if (own === 0) {
      left.push(0);
      continue;
    }
    const box = bit(boxed, i) ? [boxes.i16(), boxes.i16(), boxes.i16(), boxes.i16()] : null;
    if (own < 0) {
      if (!box) throw new Error("A composed glyph has no bounds");
      left.push(box[0] ?? 0);
      glyf.u16(own);
      for (const v of box) glyf.u16(v);
      const parts = readParts(composites);
      glyf.bytes(parts.data);
      if (parts.instructed) {
        const length = triplets.short();
        glyf.u16(length);
        glyf.bytes(instructions.bytes(length));
      }
    } else left.push(simpleGlyph(glyf, own, box, bit(overlaps, i), points, flags, triplets, instructions));
    glyf.align();
  }
  loca.u32(glyf.length);
  return { glyf: glyf.done(), loca: loca.done(), left };
}

function readParts(from: Reader): { data: Uint8Array; instructed: boolean } {
  const start = from.at;
  let [flags, instructed] = [0x20, false];
  while ((flags & 0x20) !== 0) {
    flags = from.u16();
    if ((flags & 0x100) !== 0) instructed = true;
    const scale = (flags & 0x08) !== 0 ? 2 : (flags & 0x40) !== 0 ? 4 : (flags & 0x80) !== 0 ? 8 : 0;
    from.at += 2 + ((flags & 1) !== 0 ? 4 : 2) + scale;
  }
  return { data: from.data.subarray(start, from.at), instructed };
}

function simpleGlyph(out: Writer, contours: number, box: number[] | null, overlap: boolean, points: Reader, flags: Reader, triplets: Reader, instructions: Reader): number {
  const ends: number[] = [];
  let total = 0;
  for (let i = 0; i < contours; i++) ends.push((total += points.short()) - 1);
  const list: { dx: number; dy: number; on: boolean }[] = [];
  let [x, y, minX, minY, maxX, maxY] = [0, 0, Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < total; i++) {
    const flag = flags.u8();
    const { dx, dy } = readStep(flag & 0x7f, triplets);
    x += dx;
    y += dy;
    [minX, minY, maxX, maxY] = [Math.min(minX, x), Math.min(minY, y), Math.max(maxX, x), Math.max(maxY, y)];
    list.push({ dx, dy, on: flag < 128 });
  }
  const bounds = box ?? (total > 0 ? [minX, minY, maxX, maxY] : [0, 0, 0, 0]);
  out.u16(contours);
  for (const v of bounds) out.u16(v);
  for (const end of ends) out.u16(end);
  const length = triplets.short();
  out.u16(length);
  out.bytes(instructions.bytes(length));
  // Two bytes for every step. That is longer than needed, and just as valid.
  list.forEach(({ on }, i) => out.u8((on ? 1 : 0) | (overlap && i === 0 ? 0x40 : 0)));
  for (const { dx } of list) out.u16(dx);
  for (const { dy } of list) out.u16(dy);
  return bounds[0] ?? 0;
}

/** The way from one point to the next. `kind` tells how many bytes it takes, and the signs. */
function readStep(kind: number, from: Reader): { dx: number; dy: number } {
  const signed = (bit: number, v: number) => ((kind >> bit) & 1 ? v : -v);
  const a = from.u8();
  if (kind < 10) return { dx: 0, dy: signed(0, ((kind & 14) << 7) + a) };
  if (kind < 20) return { dx: signed(0, (((kind - 10) & 14) << 7) + a), dy: 0 };
  if (kind < 84) {
    const k = kind - 20;
    return { dx: signed(0, 1 + (k & 0x30) + (a >> 4)), dy: signed(1, 1 + ((k & 0x0c) << 2) + (a & 15)) };
  }
  const b = from.u8();
  if (kind < 120) {
    const k = kind - 84;
    return { dx: signed(0, 1 + (Math.floor(k / 12) << 8) + a), dy: signed(1, 1 + ((k % 12 >> 2) << 8) + b) };
  }
  const c = from.u8();
  if (kind < 124) return { dx: signed(0, (a << 4) + (b >> 4)), dy: signed(1, ((b & 15) << 8) + c) };
  return { dx: signed(0, (a << 8) + b), dy: signed(1, (c << 8) + from.u8()) };
}

/** The space on the left of a glyph is left out where it is the same as in its outline. */
function readWidths(data: Uint8Array, wide: number, left: readonly number[]): Uint8Array {
  const from = new Reader(data);
  const flags = from.u8();
  const widths = Array.from({ length: wide }, () => from.u16());
  const space = left.map((x, i) => ((flags & (i < wide ? 1 : 2)) !== 0 ? x : from.i16()));
  const out = new Writer();
  space.forEach((v, i) => {
    if (i < wide) out.u16(widths[i] ?? 0);
    out.u16(v);
  });
  return out.done();
}
