/**
 * Document model. The zod schemas are the single source of truth: the types are
 * inferred from them, and every file read from disk is validated through them.
 */
import { z } from "zod";

// The JIT mode of zod relies on `new Function`, which our CSP forbids.
z.config({ jitless: true });

export const SCHEMA_VERSION = 1;

export const LIMITS = {
  slides: 2_000,
  nodesPerSlide: 5_000,
  textLength: 100_000,
  coordinate: 1_000_000,
  slideSize: { min: 64, max: 8192 },
} as const;

const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const finite = z.number().min(-LIMITS.coordinate).max(LIMITS.coordinate);
const size = z.number().min(0).max(LIMITS.coordinate);
const unit = z.number().min(0).max(1);
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const name = z.string().max(500);

const solidPaint = z.object({ type: z.literal("solid"), color, opacity: unit });
const linearPaint = z.object({
  type: z.literal("linear"),
  /** Degrees, clockwise. 0 points right, 90 points down. */
  angle: finite,
  stops: z.array(z.object({ offset: unit, color })).min(2).max(16),
  opacity: unit,
});
const paint = z.discriminatedUnion("type", [solidPaint, linearPaint]);
const stroke = z.object({ color, opacity: unit, width: z.number().min(0).max(500) });

/** Unrotated frame in slide coordinates. Rotation is applied around its centre. */
const frame = { x: finite, y: finite, width: size, height: size, rotation: finite };

const nodeBase = {
  id,
  name,
  ...frame,
  opacity: unit,
  visible: z.boolean(),
  locked: z.boolean(),
};

const textStyle = z.object({
  fontFamily: z.enum(["sans"]),
  fontSize: z.number().min(1).max(2000),
  fontWeight: z.number().int().min(100).max(900),
  color,
  align: z.enum(["left", "center", "right"]),
  /** Multiple of the font size. */
  lineHeight: z.number().min(0.5).max(5),
  /** Pixels in slide coordinates. */
  letterSpacing: z.number().min(-200).max(500),
});

const textNode = z.object({
  ...nodeBase,
  type: z.literal("text"),
  text: z.string().max(LIMITS.textLength),
  style: textStyle,
});

export const SHAPE_KINDS = ["rectangle", "ellipse", "triangle", "diamond", "star", "line"] as const;

const shapeNode = z.object({
  ...nodeBase,
  type: z.literal("shape"),
  shape: z.enum(SHAPE_KINDS),
  fill: paint.nullable(),
  stroke: stroke.nullable(),
  /** Top-left, top-right, bottom-right, bottom-left. Rectangles only. */
  cornerRadii: z.tuple([size, size, size, size]),
});

const imageNode = z.object({
  ...nodeBase,
  type: z.literal("image"),
  assetId: id,
  fit: z.enum(["cover", "contain", "fill"]),
  cornerRadii: z.tuple([size, size, size, size]),
});

const sceneNode = z.discriminatedUnion("type", [textNode, shapeNode, imageNode]);

export const slideSchema = z.object({
  id,
  name,
  background: paint,
  /** Painted in order: the last node is on top. */
  nodes: z.array(sceneNode).max(LIMITS.nodesPerSlide),
});

export const flowSchema = z.object({
  startSlideId: id.nullable(),
  /** Position on the infinite canvas. Independent from the playback order. */
  positions: z.record(id, z.object({ x: finite, y: finite })),
  edges: z.array(z.object({ id, from: id, to: id, isDefault: z.boolean() })).max(20_000),
});

export const IMAGE_MIME_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;

const asset = z.object({
  /** SHA-256 of the content, so identical files are stored once. */
  id: z.string().regex(/^[0-9a-f]{64}$/),
  mime: z.enum(IMAGE_MIME_TYPES),
  name,
  byteLength: z.number().int().min(1),
  width: z.number().int().min(1).max(32_768),
  height: z.number().int().min(1).max(32_768),
});

const dimension = z.number().min(LIMITS.slideSize.min).max(LIMITS.slideSize.max);

export const documentMetaSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  id,
  title: name,
  createdAt: z.string().max(64),
  slideSize: z.object({ width: dimension, height: dimension }),
  /** Order in the slide list. Playback order is defined by the flow. */
  slideOrder: z.array(id).min(1).max(LIMITS.slides),
  assets: z.record(z.string(), asset),
});

export type SolidPaint = z.infer<typeof solidPaint>;
export type LinearPaint = z.infer<typeof linearPaint>;
export type Paint = z.infer<typeof paint>;
export type Stroke = z.infer<typeof stroke>;
export type TextStyle = z.infer<typeof textStyle>;
export type TextNode = z.infer<typeof textNode>;
export type ShapeNode = z.infer<typeof shapeNode>;
export type ShapeKind = ShapeNode["shape"];
export type ImageNode = z.infer<typeof imageNode>;
export type SceneNode = z.infer<typeof sceneNode>;
export type Slide = z.infer<typeof slideSchema>;
export type Flow = z.infer<typeof flowSchema>;
export type FlowEdge = Flow["edges"][number];
export type ImageMime = (typeof IMAGE_MIME_TYPES)[number];
export type AssetInfo = z.infer<typeof asset>;
export type DocumentMeta = z.infer<typeof documentMetaSchema>;
export type CornerRadii = ShapeNode["cornerRadii"];

/** Treated as immutable. Every change produces a new object that shares unchanged parts. */
export interface PlanaDocument extends DocumentMeta {
  slides: Record<string, Slide>;
  flow: Flow;
}
