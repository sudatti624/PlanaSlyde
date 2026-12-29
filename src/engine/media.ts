/** Video, audio and moving pictures. Playing them is up to the renderer. */
import type { AssetInfo, AudioNode, ImageAsset, ImageMime, MediaAsset, MediaMime, Playback, SceneNode, VideoNode } from "./model";

export const DEFAULT_PLAYBACK: Playback = { start: "auto", loop: false, volume: 1, from: 0, to: null };

const text = (b: Uint8Array, from: number, to: number) => String.fromCharCode(...b.subarray(from, to));

/** Detects the format from the first bytes. File names and declared types are not trusted. */
export function sniffMediaType(b: Uint8Array): MediaMime | null {
  if (text(b, 4, 8) === "ftyp") return /^M4[AB] /.test(text(b, 8, 12)) ? "audio/mp4" : "video/mp4";
  // The same container is used by Matroska, which players do not open.
  if (text(b, 0, 4) === "\x1a\x45\xdf\xa3") return text(b, 0, 64).includes("webm") ? "video/webm" : null;
  if (text(b, 0, 4) === "RIFF" && text(b, 8, 12) === "WAVE") return "audio/wav";
  if (text(b, 0, 4) === "OggS") return "audio/ogg";
  if (text(b, 0, 4) === "fLaC") return "audio/flac";
  if (text(b, 0, 3) === "ID3") return "audio/mpeg";
  const [first = 0, second = 0] = b;
  // A frame of MPEG audio. The layer bits are 0 in AAC, which shares the start.
  return first === 0xff && (second & 0xe0) === 0xe0 && (second & 0x06) !== 0 ? "audio/mpeg" : null;
}

/** Whether a picture may move. Reads only what is needed to rule it out. */
export function mayMove(b: Uint8Array, mime: ImageMime): boolean {
  if (mime === "image/gif") return true;
  if (mime === "image/webp") return text(b, 12, 16) === "VP8X" && ((b[20] ?? 0) & 0x02) !== 0;
  if (mime !== "image/png") return false;
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  // The chunk that announces an animation comes before the picture.
  for (let at = 8; at + 8 <= b.length; at += 12 + view.getUint32(at)) {
    const type = text(b, at + 4, at + 8);
    if (type === "acTL") return true;
    if (type === "IDAT") return false;
  }
  return false;
}

export const isMediaAsset = (a: AssetInfo): a is MediaAsset => !a.mime.startsWith("image/");
export const isImageAsset = (a: AssetInfo): a is ImageAsset => a.mime.startsWith("image/");
export const isMediaNode = (n: SceneNode): n is VideoNode | AudioNode => n.type === "video" || n.type === "audio";

/** Everything the object needs from the assets. */
export function assetsOf(n: SceneNode): string[] {
  if (n.type === "image" || n.type === "audio") return [n.assetId];
  return n.type === "video" ? [n.assetId, ...(n.posterId ? [n.posterId] : [])] : [];
}

/** The picture that stands for the object. */
export const pictureOf = (n: SceneNode): string | null => (n.type === "image" ? n.assetId : n.type === "video" ? n.posterId : null);

const SHORTEST = 100;

/** Milliseconds. Keeps the end after the start and both inside of the file. */
export function trim(p: Playback, change: Partial<Pick<Playback, "from" | "to">>, duration: number): Playback {
  const length = Math.max(duration, SHORTEST);
  if (change.from !== undefined) {
    const from = Math.round(Math.min(Math.max(0, change.from), (p.to ?? length) - SHORTEST));
    return { ...p, from: Math.max(0, from) };
  }
  if (change.to === undefined || change.to === null || change.to >= length) return { ...p, to: change.to === undefined ? p.to : null };
  return { ...p, to: Math.round(Math.max(change.to, p.from + SHORTEST)) };
}
