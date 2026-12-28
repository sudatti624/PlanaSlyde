/** Builds a minimal .plana file without using the app, to test it from the outside. */
import { createHash } from "node:crypto";
import { crc32 } from "node:zlib";

type Entry = [name: string, data: Buffer];

/** ZIP archive with stored (uncompressed) entries. */
function zip(entries: Entry[]): Buffer {
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [name, data] of entries) {
    const path = Buffer.from(name);
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0);
    common.writeUInt16LE(0x21, 8);
    common.writeUInt32LE(crc32(data), 10);
    common.writeUInt32LE(data.length, 14);
    common.writeUInt32LE(data.length, 18);
    common.writeUInt16LE(path.length, 22);
    const local = Buffer.concat([Buffer.from("PK\x03\x04", "latin1"), common, path, data]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    directory.push(Buffer.concat([Buffer.from("PK\x01\x02\x14\x00", "latin1"), common, tail, path]));
    parts.push(local);
    offset += local.length;
  }
  const central = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.write("PK\x05\x06", "latin1");
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, central, end]);
}

interface Options { slides: number; nodesPerSlide: number; fontFamily?: string }

export function createPlanaFile({ slides, nodesPerSlide, fontFamily = "sans" }: Options): Buffer {
  const ids = Array.from({ length: slides }, (_, i) => `slide-${i}`);
  const json = (value: unknown) => Buffer.from(JSON.stringify(value));
  const node = (s: number, i: number) => {
    const base = { id: `n-${s}-${i}`, name: `Object ${i}`, x: (i * 137) % 1700, y: (i * 89) % 900, width: 200, height: 120, rotation: (i * 7) % 45, opacity: 1, visible: true, locked: false };
    return i % 4 === 0
      ? { ...base, type: "text", height: 60, text: `テキスト ${i}`, style: { fontFamily, fontSize: 40, fontWeight: 400, color: "#202020", align: "left", lineHeight: 1.5, letterSpacing: 0 } }
      : { ...base, type: "shape", shape: ["rectangle", "ellipse", "star"][i % 3], fill: { type: "solid", color: "#DDD2FA", opacity: 0.9 }, stroke: { color: "#8068F5", opacity: 1, width: 2 }, cornerRadii: [12, 12, 12, 12] };
  };
  const files: Entry[] = [
    ["document.json", json({ schemaVersion: 1, id: "doc", title: "外部ファイル", createdAt: "2027-01-01T00:00:00Z", slideSize: { width: 1920, height: 1080 }, slideOrder: ids, assets: {} })],
    ["flows/main.json", json({
      startSlideId: ids[0],
      positions: Object.fromEntries(ids.map((id, i) => [id, { x: i * 2160, y: 0 }])),
      edges: ids.slice(1).map((to, i) => ({ id: `e-${i}`, from: ids[i], to, isDefault: true })),
    })],
    ...ids.map((id, s): Entry => [`slides/${id}.json`, json({ id, name: `Slide ${s + 1}`, background: { type: "solid", color: "#FFFFFF", opacity: 1 }, nodes: Array.from({ length: nodesPerSlide }, (_, i) => node(s, i)) })]),
  ];
  const manifest = {
    format: "plana", containerVersion: 1, appVersion: "0.0.0",
    files: Object.fromEntries(files.map(([name, data]) => [name, { size: data.length, sha256: createHash("sha256").update(data).digest("hex") }])),
  };
  return zip([["manifest.json", json(manifest)], ...files]);
}
