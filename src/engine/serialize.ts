/**
 * Maps a document to the files of a .plana container and back. The container
 * itself (ZIP, manifest, checksums, atomic writes) is handled by the Rust backend.
 */
import { isValidChart } from "./chart";
import { usedAssetIds } from "./commands";
import { isImageAsset, isMediaAsset, isMediaNode, pictureOf } from "./media";
import { migrate, type RawDocument } from "./migrations";
import { ownersOf } from "./table";
import { documentMetaSchema, flowSchema, LIMITS, slideSchema, type AssetInfo, type ImageMime, type MediaMime, type PlanaDocument, type SceneNode, type Slide } from "./model";

export type Files = Map<string, Uint8Array>;

export class DocumentFormatError extends Error {
  override name = "DocumentFormatError";
}

export const EXTENSIONS: Record<ImageMime | MediaMime, string> = {
  "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif", "image/svg+xml": "svg",
  "video/mp4": "mp4", "video/webm": "webm",
  "audio/mpeg": "mp3", "audio/wav": "wav", "audio/ogg": "ogg", "audio/mp4": "m4a", "audio/flac": "flac",
};
export const THUMBNAIL_PATH = "thumbnails/cover.png";
export const assetPath = (a: AssetInfo) => `assets/${isMediaAsset(a) ? "media" : "images"}/${a.id}.${EXTENSIONS[a.mime]}`;

const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));

/** Paths of the video and audio files, which never pass through here. */
export const mediaPaths = (doc: PlanaDocument): string[] =>
  [...usedAssetIds(doc)].flatMap((id) => {
    const info = doc.assets[id];
    return info && isMediaAsset(info) ? [assetPath(info)] : [];
  });

export function serializeDocument(doc: PlanaDocument, getAsset: (id: string) => Uint8Array | undefined, thumbnail?: Uint8Array): Files {
  const files: Files = new Map();
  const { slides, flow, ...meta } = doc;
  const assets: Record<string, AssetInfo> = {};
  for (const id of usedAssetIds(doc)) {
    const info = doc.assets[id];
    const bytes = getAsset(id);
    if (info && isMediaAsset(info)) {
      assets[id] = info;
      continue;
    }
    if (!info || !bytes) throw new DocumentFormatError(`Missing asset data: ${id}`);
    assets[id] = info;
    files.set(assetPath(info), bytes);
  }
  files.set("document.json", encode({ ...meta, assets }));
  files.set("flows/main.json", encode(flow));
  for (const slide of Object.values(slides)) files.set(`slides/${slide.id}.json`, encode(slide));
  if (thumbnail) files.set(THUMBNAIL_PATH, thumbnail);
  return files;
}

function readJson(files: Files, path: string): unknown {
  const bytes = files.get(path);
  if (!bytes) throw new DocumentFormatError(`Missing file: ${path}`);
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new DocumentFormatError(`Invalid JSON: ${path}`);
  }
}

function parse<T>(schema: { safeParse(v: unknown): { success: true; data: T } | { success: false; error: { message: string } } }, value: unknown, path: string): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new DocumentFormatError(`Invalid content in ${path}: ${result.error.message.slice(0, 500)}`);
  return result.data;
}

function readObject(files: Files, path: string): Record<string, unknown> {
  const value = readJson(files, path);
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new DocumentFormatError(`Invalid content in ${path}`);
  return value as Record<string, unknown>;
}

function upgrade(files: Files): RawDocument {
  const slides = new Map<string, Record<string, unknown>>();
  for (const path of files.keys()) {
    const id = /^slides\/([A-Za-z0-9_-]+)\.json$/.exec(path)?.[1];
    if (id) slides.set(id, readObject(files, path));
  }
  return migrate({ meta: readObject(files, "document.json"), flow: readObject(files, "flows/main.json"), slides });
}

function checkNodes(nodes: readonly SceneNode[], path: string): void {
  if (new Set(nodes.map((n) => n.id)).size !== nodes.length) throw new DocumentFormatError(`Duplicate object id: ${path}`);
  for (const n of nodes)
    if (n.type === "table" && (n.cells.length !== n.rows.length || n.cells.some((line) => line.length !== n.columns.length) || n.rows.length * n.columns.length > LIMITS.tableCells || !ownersOf(n.cells)))
      throw new DocumentFormatError(`Invalid table: ${path}`);
  if (nodes.some((n) => n.type === "chart" && !isValidChart(n))) throw new DocumentFormatError(`Invalid chart: ${path}`);
}

/** `media` lists the paths of the video and audio files that are present. */
export function deserializeDocument(files: Files, media: ReadonlySet<string> = new Set()): { doc: PlanaDocument; assets: Map<string, Uint8Array> } {
  const raw = upgrade(files);
  const meta = parse(documentMetaSchema, raw.meta, "document.json");
  const flow = parse(flowSchema, raw.flow, "flows/main.json");
  const slides: Record<string, Slide> = {};
  const assets = new Map<string, Uint8Array>();

  for (const id of [...meta.slideOrder, ...meta.masters]) {
    if (slides[id]) throw new DocumentFormatError(`Duplicate slide: ${id}`);
    const path = `slides/${id}.json`;
    const slide = parse(slideSchema, raw.slides.get(id), path);
    if (slide.id !== id) throw new DocumentFormatError(`Slide id mismatch: ${path}`);
    checkNodes(slide.nodes, path);
    if (slide.masterId !== null && !meta.masters.includes(slide.masterId)) throw new DocumentFormatError(`Unknown master: ${path}`);
    const nodeIds = new Set(slide.nodes.map((n) => n.id));
    if (slide.animations.some((a) => !nodeIds.has(a.nodeId)) || new Set(slide.animations.map((a) => a.id)).size !== slide.animations.length)
      throw new DocumentFormatError(`Invalid animations: ${path}`);
    slides[id] = slide;
  }
  for (const [key, component] of Object.entries(meta.components)) {
    if (key !== component.id) throw new DocumentFormatError(`Component id mismatch: ${key}`);
    checkNodes(component.nodes, "document.json");
  }
  for (const [key, info] of Object.entries(meta.assets)) {
    const bytes = files.get(assetPath(info));
    if (key === info.id && isMediaAsset(info) && media.has(assetPath(info))) continue;
    if (key !== info.id || !bytes) throw new DocumentFormatError(`Missing asset: ${key}`);
    assets.set(info.id, bytes);
  }
  const doc: PlanaDocument = { ...meta, slides, flow };
  for (const id of usedAssetIds(doc)) if (!meta.assets[id]) throw new DocumentFormatError(`Unknown asset: ${id}`);
  // Every object needs a file of its own kind.
  for (const { nodes } of [...Object.values(slides), ...Object.values(meta.components)])
    for (const n of nodes) {
      const picture = pictureOf(n);
      const file = isMediaNode(n) ? meta.assets[n.assetId] : undefined;
      if ((picture && !isImageAsset(meta.assets[picture] as AssetInfo)) || (isMediaNode(n) && !file?.mime.startsWith(`${n.type}/`)))
        throw new DocumentFormatError(`Wrong kind of asset: ${n.id}`);
    }
  const known = (id: string) => Object.hasOwn(slides, id) && !meta.masters.includes(id);
  if ((flow.startSlideId !== null && !known(flow.startSlideId)) || flow.edges.some((e) => !known(e.from) || !known(e.to)))
    throw new DocumentFormatError("The flow refers to unknown slides");
  return { doc, assets };
}
