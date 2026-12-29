import { sniffImageType } from "@/engine/imageType";
import { sniffMediaType } from "@/engine/media";
import type { AssetInfo, ImageAsset, MediaAsset, MediaMime } from "@/engine/model";
import { EXTENSIONS } from "@/engine/serialize";
import { platform, PlatformError, type SourceFile } from "@/platform";

export class UnsupportedImageError extends Error {
  override name = "UnsupportedImageError";
}
/** The container is known, but not what is inside. */
export class UnsupportedMediaError extends Error {
  override name = "UnsupportedMediaError";
}

/** Largest file the backend takes. */
const MAX_MEDIA = 2 * 1024 ** 3;
const MAX_POSTER = 1920;
const LOAD_TIMEOUT = 20_000;

/** Original image files, kept for the session so that undo and paste can restore them. */
const files = new Map<string, Uint8Array>();
/** Video and audio files the platform keeps for the session. */
const media = new Set<string>();
const listeners = new Set<(info: ImageAsset, bytes: Uint8Array) => void>();

export const assetBytes = (id: string) => files.get(id);
export const hasAsset = (id: string) => files.has(id) || media.has(id);
export const mediaUrl = (info: MediaAsset) => platform.media.url(`${info.id}.${EXTENSIONS[info.mime]}`);

export function registerAsset(info: ImageAsset, bytes: Uint8Array): void {
  files.set(info.id, bytes);
  for (const listener of listeners) listener(info, bytes);
}

export const registerMedia = (info: MediaAsset): void => void media.add(info.id);

export function onAssetRegistered(listener: (info: ImageAsset, bytes: Uint8Array) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export const sourceOf = (file: File): SourceFile => ({
  name: file.name,
  size: file.size,
  head: async () => new Uint8Array(await file.slice(0, 64).arrayBuffer()),
  bytes: async () => new Uint8Array(await file.arrayBuffer()),
  store: (extension, onProgress) => platform.media.store(file, extension, onProgress),
});

export const importImage = (file: File): Promise<ImageAsset> => addImage(sourceOf(file));

async function addImage(file: SourceFile): Promise<ImageAsset> {
  const bytes = await file.bytes();
  const mime = sniffImageType(bytes);
  if (!mime) throw new UnsupportedImageError();
  const bitmap = await createImageBitmap(new Blob([bytes], { type: mime }));
  const { width, height } = bitmap;
  bitmap.close();
  const info: ImageAsset = { id: await sha256(bytes), mime, name: file.name.slice(0, 200), byteLength: bytes.length, width, height };
  registerAsset(info, bytes);
  return info;
}

/** Waits for an event of a player. Files it cannot play end with an error. */
function when(player: HTMLMediaElement, event: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const end = (settle: () => void) => () => {
      clearTimeout(timer);
      player.removeEventListener(event, done);
      player.removeEventListener("error", failed);
      settle();
    };
    const done = end(resolve);
    const failed = end(() => reject(new UnsupportedMediaError(player.error?.message)));
    const timer = setTimeout(failed, LOAD_TIMEOUT);
    player.addEventListener(event, done);
    player.addEventListener("error", failed);
  });
}

async function seek(player: HTMLMediaElement, seconds: number): Promise<void> {
  const done = when(player, "seeked");
  player.currentTime = seconds;
  await done;
}

function frameOf(video: HTMLVideoElement): HTMLCanvasElement {
  const scale = Math.min(1, MAX_POSTER / Math.max(video.videoWidth, video.videoHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
  canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
  canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** Many videos fade in from black, which makes a poor picture of them. */
function isBlack(source: HTMLCanvasElement): boolean {
  const canvas = Object.assign(document.createElement("canvas"), { width: 16, height: 16 });
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return false;
  context.drawImage(source, 0, 0, 16, 16);
  const { data } = context.getImageData(0, 0, 16, 16);
  for (let i = 0; i < data.length; i += 4) if ((data[i + 3] ?? 0) < 250 || Math.max(data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0) > 24) return false;
  return true;
}

const toImage = (canvas: HTMLCanvasElement, name: string): Promise<ImageAsset> => {
  // canvas.toBlob can stall for seconds, see thumbnails.ts.
  const data = canvas.toDataURL("image/webp", 0.9);
  return importImage(new File([Uint8Array.from(atob(data.slice(data.indexOf(",") + 1)), (c) => c.charCodeAt(0))], name));
};

/** The picture a video shows at the moment. */
export const captureFrame = (video: HTMLVideoElement, name: string): Promise<ImageAsset> => toImage(frameOf(video), name);

async function examine(url: string, mime: MediaMime, name: string): Promise<Pick<MediaAsset, "width" | "height" | "duration"> & { poster: ImageAsset | null }> {
  const video = document.createElement("video");
  video.crossOrigin = "anonymous";
  video.muted = true;
  video.preload = "auto";
  try {
    const loaded = when(video, "loadeddata");
    video.src = url;
    await loaded;
    // Recordings often do not say how long they are. Going to the end finds out.
    if (!Number.isFinite(video.duration)) {
      await seek(video, 1e9);
      await seek(video, 0);
    }
    const duration = Number.isFinite(video.duration) ? Math.round(video.duration * 1000) : 0;
    if (mime.startsWith("audio/")) return { width: 0, height: 0, duration, poster: null };
    // Only the sound of it can be played.
    if (video.videoWidth === 0 || video.videoHeight === 0) throw new UnsupportedMediaError("no picture");
    let frame = frameOf(video);
    if (isBlack(frame)) {
      await seek(video, Math.min(2, video.duration / 4));
      frame = frameOf(video);
    }
    return { width: video.videoWidth, height: video.videoHeight, duration, poster: await toImage(frame, name) };
  } finally {
    video.removeAttribute("src");
    video.load();
  }
}

let queue: Promise<unknown> = Promise.resolve();

export type Imported = { info: ImageAsset; poster?: undefined } | { info: MediaAsset; poster: ImageAsset | null };

/** Takes in a picture, a video or an audio file. `onProgress` is only called for the latter two, with null while nothing is known. */
export async function importFile(file: SourceFile, onProgress: (part: number | null) => void): Promise<Imported> {
  const mime = sniffMediaType(await file.head());
  if (!mime) return { info: await addImage(file) };
  if (file.size > MAX_MEDIA) throw new PlatformError("limit-exceeded", "The file is too large");
  const work = queue.then(async (): Promise<Imported> => {
    onProgress(null);
    const id = await file.store(EXTENSIONS[mime], onProgress);
    onProgress(null);
    const name = file.name.slice(0, 200);
    const { poster, ...found } = await examine(platform.media.url(`${id}.${EXTENSIONS[mime]}`), mime, name);
    const info: MediaAsset = { id, mime, name, byteLength: file.size, ...found };
    registerMedia(info);
    return { info, poster };
  });
  queue = work.catch(() => undefined);
  return work;
}

export const isAvailable = (info: AssetInfo | undefined, id: string): info is AssetInfo => info?.id === id && hasAsset(id);
