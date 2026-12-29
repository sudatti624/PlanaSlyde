/**
 * Document model. The zod schemas are the single source of truth: the types are
 * inferred from them, and every file read from disk is validated through them.
 */
import { z } from "zod";

// The JIT mode of zod relies on `new Function`, which our CSP forbids.
z.config({ jitless: true });

export const SCHEMA_VERSION = 16;

export const LIMITS = {
  slides: 2_000,
  nodesPerSlide: 5_000,
  masters: 100,
  components: 1_000,
  stacks: 1_000,
  animationsPerSlide: 2_000,
  textLength: 100_000,
  textSpans: 2_000,
  notesLength: 50_000,
  tableRows: 200,
  tableColumns: 50,
  tableCells: 2_000,
  cellText: 10_000,
  pathPoints: 20_000,
  chartSeries: 12,
  chartCategories: 200,
  chartName: 200,
  chartValue: 1e15,
  /** A day, in milliseconds. */
  mediaDuration: 86_400_000,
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
export const paintSchema = z.discriminatedUnion("type", [solidPaint, linearPaint]);
/** Offsets and blur in slide pixels. The light does not turn with the object. */
export const shadowSchema = z.object({
  color, opacity: unit,
  x: z.number().min(-500).max(500), y: z.number().min(-500).max(500), blur: z.number().min(0).max(200),
});
export const textBackgroundSchema = z.object({
  color, opacity: unit,
  padding: z.number().min(0).max(500), radius: z.number().min(0).max(1000),
  /** "lines" follows the length of each line, "box" fills the whole text box. */
  fit: z.enum(["lines", "box"]),
});
/** Drawn around the letters, which keep their shape. */
export const textOutlineSchema = z.object({ color, width: z.number().min(0).max(200) });
export const BLUR_TARGETS = ["object", "behind"] as const;
/** object: the object itself. behind: what is seen through it, as with frosted glass. */
export const blurSchema = z.object({ target: z.enum(BLUR_TARGETS), radius: z.number().min(0).max(200) });
/** How an object is mixed with what is behind it. Named as in CSS. */
export const BLEND_MODES = ["normal", "multiply", "screen", "overlay", "darken", "lighten", "color-dodge", "color-burn", "hard-light", "soft-light", "difference", "exclusion", "saturation", "color", "luminosity"] as const;
/** The part of a picture that is used, from 0 to 1. */
export const cropSchema = z.object({ x: unit, y: unit, width: unit.min(0.001), height: unit.min(0.001) })
  .refine((c) => c.x + c.width <= 1.0001 && c.y + c.height <= 1.0001, "The crop reaches over the picture");
export const strokeSchema = z.object({ color, opacity: unit, width: z.number().min(0).max(500) });

/** Unrotated frame in slide coordinates. Rotation is applied around its centre. */
const frame = { x: finite, y: finite, width: size, height: size, rotation: finite };

export const GO_TARGETS = ["next", "previous", "first", "last", "end"] as const;
/** What a click does during a presentation. Only addresses that open in a browser or mail program. */
export const actionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("url"), url: z.string().max(2000).regex(/^(https?:\/\/|mailto:)\S+$/i) }),
  z.object({ type: z.literal("slide"), slide: id }),
  z.object({ type: z.literal("go"), to: z.enum(GO_TARGETS) }),
  /** Shows and hides objects of the same slide. */
  z.object({ type: z.literal("toggle"), nodes: z.array(id).min(1).max(500) }),
]);
export type NodeAction = z.infer<typeof actionSchema>;

const nodeBase = {
  id,
  name,
  ...frame,
  opacity: unit,
  visible: z.boolean(),
  locked: z.boolean(),
  /** Groups that contain the object, the outermost first. */
  groups: z.array(id).max(8),
  /** Set on the objects that a component consists of. */
  part: z.object({ component: id, node: id }).nullable(),
  shadow: shadowSchema.nullable(),
  blur: blurSchema.nullable(),
  blend: z.enum(BLEND_MODES),
  action: actionSchema.nullable(),
};

export const LIST_TYPES = ["none", "bullet", "number"] as const;

export const textStyleSchema = z.object({
  /** "sans" is the font that comes with the app. Everything else is the name of an installed one. */
  fontFamily: z.string().trim().min(1).max(100).regex(/^[^"\\\r\n\f]+$/),
  fontSize: z.number().min(1).max(2000),
  fontWeight: z.number().int().min(100).max(900),
  italic: z.boolean(),
  underline: z.boolean(),
  color,
  align: z.enum(["left", "center", "right"]),
  /** Multiple of the font size. */
  lineHeight: z.number().min(0.5).max(5),
  /** Pixels in slide coordinates. */
  letterSpacing: z.number().min(-200).max(500),
  /** Puts a marker in front of every paragraph that is not empty. The markers are not part of the text. */
  list: z.enum(LIST_TYPES),
  background: textBackgroundSchema.nullable(),
  outline: textOutlineSchema.nullable(),
});

/** Paragraphs of a list can be moved in this many times. */
export const MAX_LEVEL = 4;

/** Letters that differ from the style of their text. Positions as in JavaScript strings. */
export const textSpanSchema = z.object({
  start: z.number().int().min(0).max(LIMITS.textLength),
  end: z.number().int().min(1).max(LIMITS.textLength),
  style: textStyleSchema.pick({ fontWeight: true, italic: true, underline: true, color: true }).partial(),
});
export type TextSpan = z.infer<typeof textSpanSchema>;

const textNode = z.object({
  ...nodeBase,
  type: z.literal("text"),
  text: z.string().max(LIMITS.textLength),
  style: textStyleSchema,
  /** In order and without overlaps. */
  spans: z.array(textSpanSchema).max(LIMITS.textSpans),
  /** How far each paragraph of a list is moved in. Missing ones are at 0. */
  levels: z.array(z.number().int().min(0).max(MAX_LEVEL)).max(LIMITS.textLength),
});

export const SHAPE_KINDS = ["rectangle", "ellipse", "triangle", "diamond", "star", "line"] as const;

const shapeNode = z.object({
  ...nodeBase,
  type: z.literal("shape"),
  shape: z.enum(SHAPE_KINDS),
  fill: paintSchema.nullable(),
  stroke: strokeSchema.nullable(),
  /** Top-left, top-right, bottom-right, bottom-left. Rectangles only. */
  cornerRadii: z.tuple([size, size, size, size]),
});

const fraction = z.number().min(-1000).max(1000);
const pathPosition = z.object({ x: fraction, y: fraction });
export const subPathSchema = z.object({
  closed: z.boolean(),
  /** In parts of the frame. in and out are the control points before and after a point. Null: a straight line. */
  points: z.array(z.object({ x: fraction, y: fraction, in: pathPosition.nullable(), out: pathPosition.nullable() })).min(2).max(LIMITS.pathPoints),
});

const pathNode = z.object({
  ...nodeBase,
  type: z.literal("path"),
  paths: z.array(subPathSchema).min(1).max(2_000).refine((p) => p.reduce((sum, s) => sum + s.points.length, 0) <= LIMITS.pathPoints, "Too many points"),
  fill: paintSchema.nullable(),
  fillRule: z.enum(["nonzero", "evenodd"]),
  stroke: strokeSchema.nullable(),
  /** The width of the line is a percentage of the shorter side, so that icons keep their look at any size. */
  scaleStroke: z.boolean(),
});

const imageNode = z.object({
  ...nodeBase,
  type: z.literal("image"),
  assetId: id,
  fit: z.enum(["cover", "contain", "fill"]),
  crop: cropSchema.nullable(),
  cornerRadii: z.tuple([size, size, size, size]),
});

export const PLAYBACK_STARTS = ["auto", "click"] as const;
export const playbackSchema = z.object({
  /** auto: as soon as the object is seen. click: on a click on the object. */
  start: z.enum(PLAYBACK_STARTS),
  loop: z.boolean(),
  volume: unit,
  /** The part to play, in milliseconds. Null: until the end. */
  from: z.number().min(0).max(LIMITS.mediaDuration),
  to: z.number().min(0).max(LIMITS.mediaDuration).nullable(),
});

const videoNode = z.object({
  ...nodeBase,
  type: z.literal("video"),
  assetId: id,
  /** The picture shown until the video plays, and wherever nothing can move. */
  posterId: id.nullable(),
  fit: z.enum(["cover", "contain", "fill"]),
  crop: cropSchema.nullable(),
  cornerRadii: z.tuple([size, size, size, size]),
  playback: playbackSchema,
});

const audioNode = z.object({
  ...nodeBase,
  type: z.literal("audio"),
  assetId: id,
  /** Of the button. */
  color,
  playback: playbackSchema,
  /** Goes on playing on the following slides. */
  across: z.boolean(),
  /** The button is seen only while editing. */
  hidden: z.boolean(),
});

export const VALIGNS = ["top", "middle", "bottom"] as const;
/** What a cell may set on its own. Everything else comes from the table. */
export const cellStyleSchema = textStyleSchema.pick({ fontFamily: true, fontSize: true, fontWeight: true, italic: true, underline: true, color: true, align: true, list: true }).partial();

export const tableCellSchema = z.object({
  text: z.string().max(LIMITS.cellText),
  style: cellStyleSchema,
  /** Null: as the row, or the table. */
  fill: color.nullable(),
  valign: z.enum(VALIGNS).nullable(),
  /** More than 1 for merged cells. The places they cover hold empty cells. */
  rowSpan: z.number().int().min(1).max(LIMITS.tableRows),
  colSpan: z.number().int().min(1).max(LIMITS.tableColumns),
});

export const tableHeaderSchema = z.object({ row: z.boolean(), column: z.boolean(), fill: color, color });

const tableNode = z.object({
  ...nodeBase,
  type: z.literal("table"),
  /** Widths. Their sum is the width of the object. */
  columns: z.array(size.min(0.01)).min(1).max(LIMITS.tableColumns),
  /** height: as shown, at least min and enough for the text. Their sum is the height of the object. */
  rows: z.array(z.object({ min: size, height: size.min(0.01) })).min(1).max(LIMITS.tableRows),
  /** By row, then by column. */
  cells: z.array(z.array(tableCellSchema)),
  style: textStyleSchema,
  /** Between the text and the edges of its cell. */
  padding: z.number().min(0).max(500),
  valign: z.enum(VALIGNS),
  fill: color.nullable(),
  /** Behind every other row. */
  stripe: color.nullable(),
  border: strokeSchema.nullable(),
  header: tableHeaderSchema,
});

export const CHART_KINDS = ["column", "bar", "line", "area", "pie", "donut"] as const;
export const LEGEND_PLACES = ["none", "top", "right", "bottom"] as const;
export const chartStyleSchema = textStyleSchema.pick({ fontFamily: true, fontSize: true, fontWeight: true, italic: true, underline: true, color: true });
export const chartSeriesSchema = z.object({
  name: z.string().max(LIMITS.chartName),
  /** One for each category. Null leaves a gap. */
  values: z.array(z.number().min(-LIMITS.chartValue).max(LIMITS.chartValue).nullable()).max(LIMITS.chartCategories),
});

const chartNode = z.object({
  ...nodeBase,
  type: z.literal("chart"),
  kind: z.enum(CHART_KINDS),
  categories: z.array(z.string().max(LIMITS.chartName)).min(1).max(LIMITS.chartCategories),
  /** Pies show the first one. */
  series: z.array(chartSeriesSchema).min(1).max(LIMITS.chartSeries),
  /** Of the series, or of the categories for pies. */
  colors: z.array(color).max(LIMITS.chartCategories),
  stacked: z.boolean(),
  legend: z.enum(LEGEND_PLACES),
  /** Writes the values next to the marks. */
  labels: z.boolean(),
  /** The numbers and lines behind the marks. */
  axis: z.boolean(),
  /** Ends of the axis. Null: from the values. */
  min: z.number().min(-LIMITS.chartValue).max(LIMITS.chartValue).nullable(),
  max: z.number().min(-LIMITS.chartValue).max(LIMITS.chartValue).nullable(),
  style: chartStyleSchema,
});

const sceneNode = z.discriminatedUnion("type", [textNode, shapeNode, pathNode, imageNode, videoNode, audioNode, tableNode, chartNode]);

const curveValue = z.number().min(-3).max(4);
/** Control points of a cubic Bezier curve. */
const bezierSchema = z.tuple([unit, curveValue, unit, curveValue]);

export const easingSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("bezier"), points: bezierSchema }),
  /** bounce: 0 settles without overshoot, 1 swings for long. */
  z.object({ type: z.literal("spring"), bounce: unit }),
  z.object({ type: z.literal("bounce") }),
  z.object({ type: z.literal("steps"), count: z.number().int().min(1).max(100) }),
]);

export const ANIMATED_PROPERTIES = ["x", "y", "scale", "rotation", "opacity", "insetLeft", "insetRight", "insetTop", "insetBottom", "blur", "draw", "tint"] as const;

/**
 * Values are relative to the design: x and y are offsets in pixels, rotation in
 * degrees, scale and opacity are factors, insets hide a fraction from that side.
 * blur is a length in pixels, draw the finished fraction of an outline, tint the
 * share of the color of the animation.
 */
export const trackSchema = z.object({
  property: z.enum(ANIMATED_PROPERTIES),
  /** at: fraction of the duration. The easing leads to the next key. Without one, that of the animation applies. */
  keys: z.array(z.object({ at: unit, value: finite, easing: easingSchema.optional() })).min(1).max(200),
});

export const ANIMATION_KINDS = ["in", "emphasis", "out"] as const;
export const ANIMATION_TRIGGERS = ["click", "with", "after"] as const;
export const TRANSIT_PRESETS = ["appear", "fade", "move", "fly", "zoom", "wipe", "spin", "blur", "draw"] as const;
/** What moves by itself in a text. */
export const TEXT_UNITS = ["object", "line", "word", "letter"] as const;
export const EMPHASIS_PRESETS = ["pulse", "shake", "wiggle", "flash", "float", "turn", "grow", "travel", "tint"] as const;

export const animationSchema = z.object({
  id,
  nodeId: id,
  /** "in" hides the object until it starts, "out" hides it once it has ended. */
  kind: z.enum(ANIMATION_KINDS),
  /** "keyframes" plays the tracks. All others are generated from their parameters. */
  preset: z.enum([...TRANSIT_PRESETS, ...EMPHASIS_PRESETS, "keyframes"]),
  /** Direction of the movement. */
  direction: z.enum(["left", "right", "up", "down"]),
  /** Strength of the preset. 1 is the usual one. */
  amount: z.number().min(0).max(10),
  tracks: z.array(trackSchema).max(ANIMATED_PROPERTIES.length),
  /** click: waits for the presenter. with: together with the previous one. after: when everything before has ended. */
  trigger: z.enum(ANIMATION_TRIGGERS),
  /** Milliseconds. */
  delay: z.number().min(0).max(600_000),
  duration: z.number().min(0).max(600_000),
  /** Number of runs. 0 repeats until the slide is left. Emphasis only. */
  repeat: z.number().int().min(0).max(1000),
  easing: easingSchema,
  /** Texts only. Everything else moves as a whole. */
  unit: z.enum(TEXT_UNITS),
  /** How much later each part starts, as a fraction of the time it takes. 1: one after the other. */
  stagger: unit,
  /** For tint. */
  color,
});

export const PATTERN_TYPES = ["none", "dots", "grid"] as const;
/** Drawn over the background and below all objects. */
export const patternSchema = z.object({
  type: z.enum(PATTERN_TYPES),
  /** Distance between two dots or lines, in pixels. */
  spacing: z.number().min(8).max(1000),
  color,
  opacity: unit,
});

export const STACK_DIRECTIONS = ["row", "column"] as const;
export const STACK_ALIGNS = ["start", "center", "end"] as const;

/** A group whose members line up by themselves. */
export const stackSchema = z.object({
  group: id,
  direction: z.enum(STACK_DIRECTIONS),
  gap: z.number().min(0).max(5000),
  align: z.enum(STACK_ALIGNS),
  /** The lowest member lies behind the others and is as large as they need. */
  backdrop: z.boolean(),
  /** Around the content, up to the edge of the backdrop. */
  padding: z.number().min(0).max(5000),
});

export const componentSchema = z.object({
  id,
  name,
  /** The group that every use lies in. Null for a single object. */
  group: id.nullable(),
  nodes: z.array(sceneNode).min(1).max(LIMITS.nodesPerSlide),
  stacks: z.array(stackSchema).max(LIMITS.stacks),
});

export const slideSchema = z.object({
  id,
  name,
  background: paintSchema,
  pattern: patternSchema,
  /** For the presenter. Never shown to the audience. */
  notes: z.string().max(LIMITS.notesLength),
  /** Painted in order: the last node is on top. */
  nodes: z.array(sceneNode).max(LIMITS.nodesPerSlide),
  stacks: z.array(stackSchema).max(LIMITS.stacks),
  /** The slide whose objects lie below the own ones, and whether its background is used too. */
  masterId: id.nullable(),
  masterBackground: z.boolean(),
  /** In playback order. */
  animations: z.array(animationSchema).max(LIMITS.animationsPerSlide),
});

export const TRANSITION_TYPES = ["none", "fade", "push", "wipe", "zoom", "morph", "camera"] as const;

export const transitionSchema = z.object({
  type: z.enum(TRANSITION_TYPES),
  /** Milliseconds. */
  duration: z.number().min(0).max(20_000),
  /** Control points of a cubic Bezier curve. */
  easing: bezierSchema,
  direction: z.enum(["left", "right", "up", "down"]),
  /** Camera only: how far it pulls back on the way. */
  lift: z.number().min(0).max(3),
  /** Camera only: roll in the middle of the flight, in degrees. */
  tilt: z.number().min(-180).max(180),
});

export const flowSchema = z.object({
  /** Seen around the slides while the camera moves. */
  background: color,
  startSlideId: id.nullable(),
  /** Position on the infinite canvas. Independent from the playback order. */
  positions: z.record(id, z.object({ x: finite, y: finite })),
  edges: z.array(z.object({ id, from: id, to: id, isDefault: z.boolean(), allowLoop: z.boolean(), transition: transitionSchema })).max(20_000),
});

export const IMAGE_MIME_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif", "image/svg+xml"] as const;
export const MEDIA_MIME_TYPES = ["video/mp4", "video/webm", "audio/mpeg", "audio/wav", "audio/ogg", "audio/mp4", "audio/flac"] as const;

const assetBase = {
  /** SHA-256 of the content, so identical files are stored once. */
  id: z.string().regex(/^[0-9a-f]{64}$/),
  name,
  byteLength: z.number().int().min(1),
};
const imageAsset = z.object({
  ...assetBase,
  mime: z.enum(IMAGE_MIME_TYPES),
  width: z.number().int().min(1).max(32_768),
  height: z.number().int().min(1).max(32_768),
});
const mediaAsset = z.object({
  ...assetBase,
  mime: z.enum(MEDIA_MIME_TYPES),
  /** 0 for audio. */
  width: z.number().int().min(0).max(32_768),
  height: z.number().int().min(0).max(32_768),
  /** Milliseconds. */
  duration: z.number().min(0).max(LIMITS.mediaDuration),
});
const asset = z.union([imageAsset, mediaAsset]);

const dimension = z.number().min(LIMITS.slideSize.min).max(LIMITS.slideSize.max);

export const documentMetaSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  id,
  title: name,
  createdAt: z.string().max(64),
  slideSize: z.object({ width: dimension, height: dimension }),
  /** Order in the slide list. Playback order is defined by the flow. */
  slideOrder: z.array(id).min(1).max(LIMITS.slides),
  /** Slides that are only used by others. They are not in the list and not in the flow. */
  masters: z.array(id).max(LIMITS.masters),
  components: z.record(z.string(), componentSchema),
  assets: z.record(z.string(), asset),
});

export type SolidPaint = z.infer<typeof solidPaint>;
export type LinearPaint = z.infer<typeof linearPaint>;
export type Paint = z.infer<typeof paintSchema>;
export type Stroke = z.infer<typeof strokeSchema>;
export type Shadow = z.infer<typeof shadowSchema>;
export type TextBackground = z.infer<typeof textBackgroundSchema>;
export type TextOutline = z.infer<typeof textOutlineSchema>;
export type ListType = (typeof LIST_TYPES)[number];
export type TextStyle = z.infer<typeof textStyleSchema>;
export type TextNode = z.infer<typeof textNode>;
export type ShapeNode = z.infer<typeof shapeNode>;
export type ShapeKind = ShapeNode["shape"];
export type ImageNode = z.infer<typeof imageNode>;
export type VideoNode = z.infer<typeof videoNode>;
export type AudioNode = z.infer<typeof audioNode>;
export type Playback = z.infer<typeof playbackSchema>;
export type TableNode = z.infer<typeof tableNode>;
export type TableCell = z.infer<typeof tableCellSchema>;
export type CellStyle = z.infer<typeof cellStyleSchema>;
export type ChartNode = z.infer<typeof chartNode>;
export type ChartKind = ChartNode["kind"];
export type ChartStyle = z.infer<typeof chartStyleSchema>;
export type SceneNode = z.infer<typeof sceneNode>;
export type SlidePattern = z.infer<typeof patternSchema>;
export type Slide = z.infer<typeof slideSchema>;
export type Easing = z.infer<typeof easingSchema>;
export type Track = z.infer<typeof trackSchema>;
export type AnimatedProperty = Track["property"];
export type TextUnit = (typeof TEXT_UNITS)[number];
export type Animation = z.infer<typeof animationSchema>;
export type AnimationPreset = Animation["preset"];
export type Flow = z.infer<typeof flowSchema>;
export type Transition = z.infer<typeof transitionSchema>;
export type FlowEdge = Flow["edges"][number];
export type SubPath = z.infer<typeof subPathSchema>;
export type PathNode = z.infer<typeof pathNode>;
export type Blur = z.infer<typeof blurSchema>;
export type BlendMode = (typeof BLEND_MODES)[number];
export type ImageMime = (typeof IMAGE_MIME_TYPES)[number];
export type MediaMime = (typeof MEDIA_MIME_TYPES)[number];
export type ImageAsset = z.infer<typeof imageAsset>;
export type MediaAsset = z.infer<typeof mediaAsset>;
export type AssetInfo = z.infer<typeof asset>;
export type Stack = z.infer<typeof stackSchema>;
export type Component = z.infer<typeof componentSchema>;
export type DocumentMeta = z.infer<typeof documentMetaSchema>;
export type CornerRadii = ShapeNode["cornerRadii"];

/** Treated as immutable. Every change produces a new object that shares unchanged parts. */
export interface PlanaDocument extends DocumentMeta {
  slides: Record<string, Slide>;
  flow: Flow;
}

export const DEFAULT_PATTERN: SlidePattern = { type: "none", spacing: 40, color: "#202020", opacity: 0.2 };

/** Camera Fly, the signature transition. */
export const DEFAULT_TRANSITION: Transition = { type: "camera", duration: 1400, easing: [0.65, 0, 0.35, 1], direction: "left", lift: 1, tilt: 0 };
