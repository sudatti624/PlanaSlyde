/** Binary layout shared with the backend, see `encode_frame` in src-tauri/src/container.rs. */
import type { Files } from "@/engine/serialize";
import type { StoredProject } from "./types";

export function encodeFrame({ files, media }: StoredProject, path?: string): Uint8Array {
  const entries = [...files].map(([name, data]) => ({ name, size: data.length }));
  const header = new TextEncoder().encode(JSON.stringify({ path, media: [...media], entries }));
  const out = new Uint8Array(4 + header.length + entries.reduce((sum, e) => sum + e.size, 0));
  new DataView(out.buffer).setUint32(0, header.length, true);
  out.set(header, 4);
  let offset = 4 + header.length;
  for (const data of files.values()) {
    out.set(data, offset);
    offset += data.length;
  }
  return out;
}

export function decodeFrame(buffer: ArrayBuffer): StoredProject {
  const length = new DataView(buffer).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, length))) as { media: string[]; entries: { name: string; size: number }[] };
  const files: Files = new Map();
  let offset = 4 + length;
  for (const { name, size } of header.entries) {
    files.set(name, new Uint8Array(buffer, offset, size));
    offset += size;
  }
  return { files, media: new Set(header.media) };
}
