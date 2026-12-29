/** A small archive without compression, for the workbooks behind charts. */
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of data) c = (TABLE[(c ^ b) & 0xff] ?? 0) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function storeZip(files: ReadonlyMap<string, Uint8Array>): Uint8Array {
  const parts: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let offset = 0;
  const record = (signature: number, size: number, fill: (view: DataView, at: number) => void, name: Uint8Array) => {
    const out = new Uint8Array(size + name.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, signature, true);
    fill(view, signature === 0x02014b50 ? 6 : 4);
    out.set(name, size);
    return out;
  };
  for (const [path, data] of files) {
    const name = new TextEncoder().encode(path);
    const crc = crc32(data);
    const common = (v: DataView, at: number) => {
      v.setUint16(at, 20, true);
      v.setUint16(at + 8, 0x21, true);
      v.setUint32(at + 10, crc, true);
      v.setUint32(at + 14, data.length, true);
      v.setUint32(at + 18, data.length, true);
      v.setUint16(at + 22, name.length, true);
    };
    const start = offset;
    directory.push(record(0x02014b50, 46, (v, at) => {
      v.setUint16(4, 20, true);
      common(v, at);
      v.setUint32(42, start, true);
    }, name));
    const head = record(0x04034b50, 30, common, name);
    parts.push(head, data);
    offset += head.length + data.length;
  }
  const size = directory.reduce((sum, d) => sum + d.length, 0);
  const end = new Uint8Array(22);
  const view = new DataView(end.buffer);
  view.setUint32(0, 0x06054b50, true);
  view.setUint16(8, files.size, true);
  view.setUint16(10, files.size, true);
  view.setUint32(12, size, true);
  view.setUint32(16, offset, true);
  const all = [...parts, ...directory, end];
  const out = new Uint8Array(offset + size + 22);
  let at = 0;
  for (const p of all) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
