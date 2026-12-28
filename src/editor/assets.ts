import { sniffImageType } from "@/engine/imageType";
import type { AssetInfo } from "@/engine/model";

export class UnsupportedImageError extends Error {
  override name = "UnsupportedImageError";
}

/** Original image files, kept for the session so that undo and paste can restore them. */
const files = new Map<string, Uint8Array>();
const listeners = new Set<(info: AssetInfo, bytes: Uint8Array) => void>();

export const assetBytes = (id: string) => files.get(id);

export function registerAsset(info: AssetInfo, bytes: Uint8Array): void {
  files.set(info.id, bytes);
  for (const listener of listeners) listener(info, bytes);
}

export function onAssetRegistered(listener: (info: AssetInfo, bytes: Uint8Array) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function importImage(file: File): Promise<AssetInfo> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mime = sniffImageType(bytes);
  if (!mime) throw new UnsupportedImageError();
  const bitmap = await createImageBitmap(new Blob([bytes], { type: mime }));
  const { width, height } = bitmap;
  bitmap.close();
  const info: AssetInfo = { id: await sha256(bytes), mime, name: file.name.slice(0, 200), byteLength: bytes.length, width, height };
  registerAsset(info, bytes);
  return info;
}
