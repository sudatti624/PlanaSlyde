import { createId } from "./id";
import {
  DEFAULT_PATTERN, SCHEMA_VERSION,
  type AudioNode, type ImageAsset, type ImageNode, type MediaAsset, type VideoNode, type Paint, type PathNode, type SubPath, type PlanaDocument, type ShapeKind, type ShapeNode, type Slide, type TextNode, type TextStyle,
} from "./model";
import type { Rect } from "./geometry";
import { DEFAULT_PLAYBACK } from "./media";
import { intoFrame, pathBounds } from "./path";

export const SLIDE_SIZES = {
  "16:9": { width: 1920, height: 1080 },
  "16:10": { width: 1920, height: 1200 },
  "4:3": { width: 1600, height: 1200 },
  "9:16": { width: 1080, height: 1920 },
} as const;
export type SlideSizePreset = keyof typeof SLIDE_SIZES;

export const solid = (color: string, opacity = 1): Paint => ({ type: "solid", color, opacity });

const base = (name: string, rect: Rect) => ({
  id: createId(), name, ...rect, rotation: 0, opacity: 1, visible: true, locked: false, groups: [], part: null, action: null, shadow: null, blur: null, blend: "normal" as const,
});

export const DEFAULT_TEXT_STYLE: TextStyle = {
  fontFamily: "sans", fontSize: 48, fontWeight: 400, color: "#202020", align: "left", lineHeight: 1.5, letterSpacing: 0,
  italic: false, underline: false, list: "none", background: null, outline: null,
};

export const createText = (name: string, text: string, rect: Rect, style: Partial<TextStyle> = {}): TextNode => ({
  ...base(name, rect), type: "text", text, style: { ...DEFAULT_TEXT_STYLE, ...style }, spans: [], levels: [],
});

export const createShape = (name: string, shape: ShapeKind, rect: Rect): ShapeNode => ({
  ...base(name, rect),
  type: "shape",
  shape,
  fill: shape === "line" ? null : solid("#DDD2FA"),
  stroke: shape === "line" ? { color: "#202020", opacity: 1, width: 6 } : null,
  cornerRadii: shape === "rectangle" ? [24, 24, 24, 24] : [0, 0, 0, 0],
});

/** Outlines in the coordinates of the slide. */
export function createPath(name: string, paths: readonly SubPath[], look: Partial<Pick<PathNode, "fill" | "stroke" | "fillRule" | "scaleStroke">> = {}): PathNode {
  const box = pathBounds(paths) ?? { x: 0, y: 0, width: 0, height: 0 };
  return { ...base(name, box), type: "path", paths: intoFrame(paths, box), fill: null, fillRule: "nonzero", stroke: { color: "#202020", opacity: 1, width: 6 }, scaleStroke: false, ...look };
}

export const createImage = (asset: ImageAsset, rect: Rect): ImageNode => ({
  ...base(asset.name, rect), type: "image", assetId: asset.id, fit: "cover", crop: null, cornerRadii: [0, 0, 0, 0],
});

export const createVideo = (asset: MediaAsset, poster: ImageAsset | null, rect: Rect): VideoNode => ({
  ...base(asset.name, rect), type: "video", assetId: asset.id, posterId: poster?.id ?? null, fit: "cover", crop: null, cornerRadii: [0, 0, 0, 0], playback: DEFAULT_PLAYBACK,
});

export const createAudio = (asset: MediaAsset, rect: Rect): AudioNode => ({
  ...base(asset.name, rect), type: "audio", assetId: asset.id, color: "#8068F5", playback: DEFAULT_PLAYBACK, across: false, hidden: false,
});

export const createSlide = (name: string): Slide => ({ id: createId(), name, background: solid("#FFFFFF"), pattern: DEFAULT_PATTERN, notes: "", nodes: [], stacks: [], masterId: null, masterBackground: false, animations: [] });

export function createDocument(title: string, slideName: string, slideSize: { width: number; height: number } = SLIDE_SIZES["16:9"]): PlanaDocument {
  const slide = createSlide(slideName);
  return {
    schemaVersion: SCHEMA_VERSION,
    id: createId(),
    title,
    createdAt: new Date().toISOString(),
    slideSize: { ...slideSize },
    slideOrder: [slide.id],
    masters: [],
    components: {},
    assets: {},
    slides: { [slide.id]: slide },
    flow: { background: "#EDE8FB", startSlideId: slide.id, positions: { [slide.id]: { x: 0, y: 0 } }, edges: [] },
  };
}

/** Keeps a new text box on the slide. One started outside of the slide stays where it is. */
export function fitTextBox(x: number, width: number, slideWidth: number): { x: number; width: number } {
  if (x < 0 || x >= slideWidth) return { x, width };
  const margin = slideWidth * 0.03;
  const narrow = Math.min(width, slideWidth * 0.15);
  const fitted = Math.min(width, Math.max(narrow, slideWidth - margin - x));
  return { x: Math.max(0, Math.min(x, slideWidth - margin - fitted)), width: fitted };
}
