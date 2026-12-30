/**
 * What AI applications can do. Every tool goes through the same document
 * operations and the same history as the user interface.
 */
import { z } from "zod";
import { createAnimation, presetsOf } from "@/engine/animation";
import * as commands from "@/engine/commands";
import { checkSlide } from "@/engine/checks";
import { DEFAULT_TEXT_STYLE, createImage, createPath, createShape, createSlide, createText, solid } from "@/engine/factory";
import * as flow from "@/engine/flow";
import { createComponent, instanceOf, lockedElsewhere, placeComponent, ungroup, updateComponent } from "@/engine/components";
import { boundsOf, unionBounds } from "@/engine/geometry";
import { groupNodes } from "@/engine/groups";
import { addMaster, applyMaster, composeSlide, isMaster, removeMaster } from "@/engine/masters";
import { suggestStack, withStack } from "@/engine/stack";
import { fitChanged, selectedGroup } from "../reuseActions";
import { localPath, parsePath, pathData } from "@/engine/path";
import { createIcon, findIcons, iconNamed, loadIcons, type Icon } from "../icons";
import { BLEND_MODES, blurSchema, cropSchema, CHART_KINDS, chartSeriesSchema, chartStyleSchema, LEGEND_PLACES, MAX_LEVEL, textSpanSchema, type TextNode, type TextSpan, TRANSITION_TYPES, actionSchema, animationSchema, cellStyleSchema, playbackSchema, IMAGE_MIME_TYPES, DEFAULT_PATTERN, LIMITS, STACK_DIRECTIONS, stackSchema, paintSchema, patternSchema, tableHeaderSchema, VALIGNS, SHAPE_KINDS, shadowSchema, strokeSchema, textStyleSchema, transitionSchema, type PlanaDocument, type SceneNode, type Slide, type ChartNode, type TableNode } from "@/engine/model";
import { createChart, isValidChart, styleChart } from "@/engine/chart";
import * as table from "@/engine/table";
import { platform, type McpPermission } from "@/platform";
import { loadFonts } from "@/renderer/text";
import { fitText } from "../actions";
import { importImage, UnsupportedImageError } from "../assets";
import { applyChange, currentDocument, documentStore, hasUnsavedChanges, redoChange, undoChange } from "../documentStore";
import { editorStore, select } from "../editorStore";
import { newProject, saveProject } from "../project";
import { t } from "../settings";
import { slideImage } from "../thumbnails";
import { flowImage } from "../flowImage";
import { installedFonts } from "../fonts";
import { normalizeSpans, styleLetters, withText } from "@/engine/richText";
import { designOf } from "@/engine/design";

/** A problem the AI can read and react to. */
export class ToolError extends Error {
  override name = "ToolError";
}

export interface ToolContext {
  /** Changes with the same key become one undo step. */
  mergeKey: string | null;
  transaction(action: "begin" | "commit" | "rollback"): void;
}
export interface ToolResult<T> { value: T; image?: { data: string; mimeType: string } }

export interface Tool {
  name: string;
  title: string;
  description: string;
  permission: McpPermission;
  readOnly: boolean;
  destructive: boolean;
  /** Address under which clients can also read the result, with the only argument in braces. */
  resource: string | null;
  input: z.ZodType;
  output: z.ZodType;
  run(args: unknown, context: ToolContext): Promise<ToolResult<unknown>>;
}

interface Definition<I extends z.ZodType, O extends z.ZodType> {
  name: string;
  title: string;
  description: string;
  permission: McpPermission;
  readOnly?: boolean;
  destructive?: boolean;
  resource?: string;
  input: I;
  output: O;
  run(args: z.output<I>, context: ToolContext): ToolResult<z.input<O>> | Promise<ToolResult<z.input<O>>>;
}

const define = <I extends z.ZodType, O extends z.ZodType>(d: Definition<I, O>): Tool => ({
  ...d,
  readOnly: d.readOnly ?? false,
  destructive: d.destructive ?? false,
  resource: d.resource ?? null,
  run: async (args, context) => {
    const parsed = d.input.safeParse(args);
    if (!parsed.success) throw new ToolError(`Invalid arguments: ${z.prettifyError(parsed.error)}`);
    return d.run(parsed.data, context);
  },
});

// Inputs

const id = z.string().max(64);
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const coordinate = z.number().min(-100_000).max(100_000);
const length = z.number().min(0).max(100_000);
const unit = z.number().min(0).max(1);
const paint = z.union([color, paintSchema]).describe("A color such as #8068F5, or a paint with opacity or a linear gradient");
const placement = {
  name: z.string().max(200).optional(),
  rotation: z.number().min(-3600).max(3600).optional().describe("Degrees, clockwise"),
  opacity: unit.optional(),
  shadow: shadowSchema.nullable().optional().describe("Offsets and blur in pixels. x 0 and y 0 make a glow. null removes it"),
  blur: blurSchema.nullable().optional().describe("radius in pixels. target object blurs the object itself. target behind makes shapes look like frosted glass: give them a fill with an opacity of about 0.3, and leave blend at normal"),
  action: actionSchema.nullable().optional().describe("What a click does during the presentation. url opens a page, slide goes to a slide by id, go moves to the next, previous, first or last slide or ends, toggle shows and hides other objects of the slide by id. Objects with visible false wait hidden until their button shows them"),
  blend: z.enum(BLEND_MODES).optional().describe("How the object is mixed with what is behind it. Default normal"),
};
const style = textStyleSchema.partial().describe("fontFamily is \"sans\", the font of the app, or the exact name of a font installed on this computer. Defaults: sans, 48 px, weight 400, #202020, left, line height 1.5, not italic, not underlined, list \"none\", no background, no outline. The padding of a background reaches over the text box. A list puts a marker in front of every line of the text that is not empty, so do not type bullets or numbers yourself");
const radius = z.number().min(0).max(10_000).describe("Corner radius of rectangles and images");
const text = z.string().max(LIMITS.textLength);
const richText = {
  spans: z.array(textSpanSchema.strict()).max(LIMITS.textSpans).optional().describe("Texts only. Letters from start up to end (UTF-16 positions, end not included) with a look of their own: fontWeight, italic, underline, color. Replaces all earlier spans"),
  levels: z.array(z.number().int().min(0).max(MAX_LEVEL)).max(LIMITS.textLength).optional().describe("Texts with a list only. How far each line is moved in, 0 to 4, by line"),
};
const pattern = patternSchema.partial().describe("Dots or squared paper over the background. Defaults: none, spacing 40, #202020, opacity 0.2");
const notes = z.string().max(LIMITS.notesLength);

const tableOptions = {
  style: style.optional().describe("For all cells. Default 28 px. The background and outline of texts do not apply"),
  columnWidths: z.array(z.number().min(1).max(100_000)).max(LIMITS.tableColumns).optional().describe("In any unit: only the proportions count. Default: equal"),
  header: tableHeaderSchema.partial().optional().describe("The first row and column may look different. Default: row true, column false, fill #8068F5, color #FFFFFF"),
  stripe: color.nullable().optional().describe("Behind every other row. Default null"),
  tableFill: color.nullable().optional().describe("Behind all cells. Default null"),
  border: strokeSchema.nullable().optional(),
  padding: z.number().min(0).max(500).optional().describe("Between text and cell edges"),
  valign: z.enum(VALIGNS).optional(),
};
const chartData = {
  categories: z.array(z.string().max(LIMITS.chartName)).min(1).max(LIMITS.chartCategories),
  series: z.array(chartSeriesSchema.strict()).min(1).max(LIMITS.chartSeries).describe("Each needs as many values as there are categories. null leaves a gap. Pies and donuts show only the first series"),
};
const chartOptions = {
  kind: z.enum(CHART_KINDS).describe("column: vertical bars, bar: horizontal ones, for long names. line: over time. pie, donut: parts of a whole, at most six"),
  colors: z.array(color).max(LIMITS.chartCategories).optional().describe("Of the series, or of the categories for pies. The default colors can be told apart by color blind people"),
  stacked: z.boolean().optional(),
  legend: z.enum(LEGEND_PLACES).optional().describe("Left out by itself when there is only one series"),
  labels: z.boolean().optional().describe("Writes the values, or the percentages of pies, next to the marks"),
  axis: z.boolean().optional().describe("Numbers and lines behind the marks. Default true"),
  min: z.number().min(-LIMITS.chartValue).max(LIMITS.chartValue).nullable().optional().describe("End of the axis. Default null: from the values"),
  max: z.number().min(-LIMITS.chartValue).max(LIMITS.chartValue).nullable().optional(),
};
const CHART_FIELDS = ["categories", "series", "kind", "colors", "stacked", "legend", "labels", "axis", "min", "max"] as const;
const chartStyle = chartStyleSchema.partial().describe("For all texts of the chart. Default 28 px");
type TableOptions = z.infer<z.ZodObject<typeof tableOptions>>;

const objectInput = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("text"), text, ...richText, x: coordinate, y: coordinate, width: length, style: style.optional(), ...placement }),
  z.strictObject({
    type: z.literal("shape"), shape: z.enum(SHAPE_KINDS), x: coordinate, y: coordinate, width: length, height: length,
    fill: paint.nullable().optional(), stroke: strokeSchema.nullable().optional(),
    cornerRadius: radius.optional().describe("Rectangles only. Default 24, use 0 for sharp corners"), ...placement,
  }),
  z.strictObject({
    type: z.literal("path"), d: z.string().min(1).max(200_000).describe("SVG path data in slide pixels. Absolute positions, so M100 100 is 100 pixels from the left and the top of the slide"),
    fill: paint.nullable().optional(), stroke: strokeSchema.nullable().optional(), fillRule: z.enum(["nonzero", "evenodd"]).optional(), ...placement,
  }),
  z.strictObject({ type: z.literal("icon"), icon: z.string().max(100).describe("Name from find_icons"), x: coordinate, y: coordinate, size: z.number().min(1).max(10_000), color: color.optional(), ...placement }),
  z.strictObject({
    type: z.literal("table"), x: coordinate, y: coordinate, width: length, ...placement, ...tableOptions,
    cells: z.array(z.array(z.string().max(LIMITS.cellText)).min(1).max(LIMITS.tableColumns)).min(1).max(LIMITS.tableRows).describe("Texts, by row and then by column. All rows need the same length. The height follows from the texts"),
  }),
  z.strictObject({ type: z.literal("chart"), x: coordinate, y: coordinate, width: length, height: length, ...placement, ...chartData, ...chartOptions, style: chartStyle.optional() }),
]);
type ObjectInput = z.infer<typeof objectInput>;

const objectPatch = z.strictObject({
  id,
  x: coordinate.optional(), y: coordinate.optional(), width: length.optional(), height: length.optional().describe("Not for text"),
  visible: z.boolean().optional(), ...placement,
  text: text.optional(), ...richText, ...tableOptions, ...z.object({ ...chartData, ...chartOptions }).partial().shape, style: style.optional(),
  cells: z.array(z.strictObject({
    row: z.number().int().min(0), column: z.number().int().min(0), text: z.string().max(LIMITS.cellText).optional(),
    style: cellStyleSchema.optional(), fill: color.nullable().optional(), valign: z.enum(VALIGNS).nullable().optional(),
  })).max(LIMITS.tableCells).optional().describe("Tables only. Rows and columns count from 0"),
  fill: paint.nullable().optional(), stroke: strokeSchema.nullable().optional(), cornerRadius: radius.optional(),
  fit: z.enum(["cover", "contain", "fill"]).optional().describe("Images and videos only"),
  crop: cropSchema.nullable().optional().describe("Images and videos only. The part of the picture that is used, from 0 to 1. null: all of it. fit places this part in the frame"),
  playback: playbackSchema.partial().optional().describe("Video and audio only. start auto: as soon as the object is seen. from and to: the part to play, in milliseconds; to null: until the end"),
  across: z.boolean().optional().describe("Audio only. Goes on playing on the following slides"),
  hidden: z.boolean().optional().describe("Audio only. The audience does not see the button"),
});
type ObjectPatch = z.infer<typeof objectPatch>;

const toPaint = (p: z.infer<typeof paint>) => (typeof p === "string" ? solid(p) : p);
const toFill = (p: z.infer<typeof paint> | null) => (p === null ? null : toPaint(p));
const corners = (r: number): [number, number, number, number] => [r, r, r, r];

const defined = <T extends object>(o: T): { [K in keyof T]: Exclude<T[K], undefined> } =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as { [K in keyof T]: Exclude<T[K], undefined> };

const TABLE_FIELDS = ["columnWidths", "header", "stripe", "tableFill", "border", "padding", "valign"] as const;

function withOptions(node: TableNode, o: TableOptions): TableNode {
  if (o.columnWidths && o.columnWidths.length !== node.columns.length) throw new ToolError(`columnWidths needs ${node.columns.length} values.`);
  const sum = o.columnWidths?.reduce((a, b) => a + b, 0) ?? 1;
  const next = o.style ? table.styleCells(node, null, defined(o.style)) : node;
  return {
    ...next,
    ...(o.columnWidths && { columns: o.columnWidths.map((w) => (w * node.width) / sum) }),
    ...(o.header && { header: { ...next.header, ...defined(o.header) } }),
    ...(o.stripe !== undefined && { stripe: o.stripe }),
    ...(o.tableFill !== undefined && { fill: o.tableFill }),
    ...(o.border !== undefined && { border: o.border }),
    ...(o.padding !== undefined && { padding: o.padding }),
    ...(o.valign && { valign: o.valign }),
  };
}

const rowsAndColumns = (cells: readonly (readonly string[])[]) => {
  const columns = cells[0]?.length ?? 0;
  if (cells.some((line) => line.length !== columns)) throw new ToolError("All rows of a table need the same number of cells.");
  if (cells.length * columns > LIMITS.tableCells) throw new ToolError(`A table can have at most ${LIMITS.tableCells} cells.`);
};

function checkChart(node: ChartNode): ChartNode {
  if (!isValidChart(node)) throw new ToolError(`Every series needs ${node.categories.length} values, one for each category.`);
  if (node.min !== null && node.max !== null && node.min >= node.max) throw new ToolError("min has to be smaller than max.");
  return node;
}

const withRich = (node: TextNode, { spans, levels }: { spans?: TextSpan[] | undefined; levels?: number[] | undefined }): TextNode =>
  ({ ...node, ...(spans && { spans: normalizeSpans(spans, node.text.length) }), ...(levels && { levels }) });

function build(input: ObjectInput, icons: ReadonlyMap<string, Icon> | null = null): SceneNode {
  const { name, rotation = 0, opacity = 1, shadow = null, blur = null, blend = "normal", action = null } = input;
  const extra = { rotation, opacity, shadow, blur, blend, action };
  if (input.type === "text") {
    const node = createText(name ?? t("text"), input.text, { x: input.x, y: input.y, width: Math.max(1, input.width), height: 0 }, defined(input.style ?? {}));
    // Rotation turns around the centre, so the height has to be known first.
    return { ...fitText(withRich(node, input)), ...extra };
  }
  if (input.type === "path") {
    const paths = parsePath(input.d);
    if (paths.length === 0) throw new ToolError("The path data draws nothing.");
    if (paths.reduce((sum, p) => sum + p.points.length, 0) > LIMITS.pathPoints) throw new ToolError(`A path can have at most ${LIMITS.pathPoints} points.`);
    const { fill = null, stroke, fillRule = "nonzero" } = input;
    return { ...createPath(name ?? t("path"), paths, { fill: toFill(fill), fillRule, ...(stroke !== undefined ? { stroke } : fill !== null && { stroke: null }) }), ...extra };
  }
  if (input.type === "icon") {
    const icon = icons ? iconNamed(icons, input.icon) : undefined;
    if (!icon) throw new ToolError(`There is no icon "${input.icon}". See find_icons.`);
    const node = createIcon(icon, { x: input.x + input.size / 2, y: input.y + input.size / 2 }, input.size, input.color ?? "#202020");
    return { ...node, name: name ?? node.name, ...extra };
  }
  if (input.type === "table") {
    rowsAndColumns(input.cells);
    const { header, ...options } = input;
    const look = { ...DEFAULT_TEXT_STYLE, fontSize: 28, lineHeight: 1.4, ...defined(input.style ?? {}), background: null, outline: null };
    const node = table.createTable(name ?? t("table"), { x: input.x, y: input.y, width: Math.max(1, input.width) }, input.cells, look);
    return { ...fitText(withOptions(node, { ...options, style: undefined, header })), ...extra };
  }
  if (input.type === "chart") {
    const { type: _type, name: _name, x, y, width, height, style: own, categories, series, kind, ...options } = input;
    const { fontFamily, fontWeight, italic, underline, color: ink } = DEFAULT_TEXT_STYLE;
    const node = createChart(name ?? t("chart"), kind, { x, y, width, height }, { categories, series }, { fontFamily, fontWeight, italic, underline, color: ink, fontSize: 28, ...defined(own ?? {}) });
    return checkChart({ ...node, ...defined(options), ...extra });
  }
  const { x, y, width, height, shape } = input;
  return {
    ...createShape(name ?? t(shape), shape, { x, y, width, height }), ...extra,
    ...(input.fill !== undefined && { fill: toFill(input.fill) }),
    ...(input.stroke !== undefined && { stroke: input.stroke }),
    ...(input.cornerRadius !== undefined && { cornerRadii: corners(input.cornerRadius) }),
  };
}

function patchNode(node: SceneNode, patch: ObjectPatch): SceneNode {
  const { id: _id, text, spans, levels, style, fill, stroke, cornerRadius, fit, crop, playback, across, hidden, height, cells, columnWidths, header, stripe, tableFill, border, padding, valign, categories, series, kind, colors, stacked, legend, labels, axis, min, max, ...common } = patch;
  const charted = { categories, series, kind, colors, stacked, legend, labels, axis, min, max };
  const options = { columnWidths, header, stripe, tableFill, border, padding, valign };
  const wrong = (field: string) => new ToolError(`"${field}" does not apply to the ${node.type} object ${node.id}.`);
  if (node.type !== "text" && text !== undefined) throw wrong("text");
  if (node.type !== "text" && node.type !== "table" && node.type !== "chart" && style) throw wrong("style");
  const foreign = node.type === "chart" ? undefined : CHART_FIELDS.find((key) => charted[key] !== undefined);
  if (foreign) throw wrong(foreign);
  const stray = node.type === "table" ? undefined : cells ? "cells" : TABLE_FIELDS.find((key) => options[key] !== undefined);
  if (stray) throw wrong(stray);
  if (node.type !== "shape" && node.type !== "path" && (fill !== undefined || stroke !== undefined)) throw wrong(fill !== undefined ? "fill" : "stroke");
  if (node.type !== "image" && node.type !== "video" && (fit || crop !== undefined)) throw wrong(fit ? "fit" : "crop");
  if (node.type !== "video" && node.type !== "audio" && playback) throw wrong("playback");
  if (node.type !== "audio" && (across !== undefined || hidden !== undefined)) throw wrong(across !== undefined ? "across" : "hidden");
  if (node.type === "audio" && cornerRadius !== undefined) throw wrong("cornerRadius");
  if (node.type === "text" && (height !== undefined || cornerRadius !== undefined)) throw wrong(height !== undefined ? "height" : "cornerRadius");
  if (node.type === "path" && cornerRadius !== undefined) throw wrong("cornerRadius");
  if (node.type === "chart") {
    if (cornerRadius !== undefined) throw wrong("cornerRadius");
    return checkChart({ ...styleChart(node, defined(style ?? {})), ...defined(common), ...defined(charted), height: height ?? node.height });
  }
  if (node.type === "table") {
    if (cornerRadius !== undefined) throw wrong("cornerRadius");
    const missing = cells?.find((c) => c.row >= node.rows.length || c.column >= node.columns.length);
    if (missing) throw new ToolError(`The table has ${node.rows.length} rows and ${node.columns.length} columns. There is no cell at row ${missing.row}, column ${missing.column}.`);
    const styled = withOptions(node, { ...options, style });
    const filled = (cells ?? []).reduce((n, { row, column, text: words, style: own, fill: color, valign: place }) =>
      table.changeCells(n, table.cellRange(n, { row, column }), (c) => ({
        ...c, ...(words !== undefined && { text: words }), ...(color !== undefined && { fill: color }), ...(place !== undefined && { valign: place }), style: { ...c.style, ...defined(own ?? {}) },
      })), styled);
    // The new widths first: a changed frame scales whatever the columns are.
    return fitText({ ...fitText(filled), ...defined(common), ...(height !== undefined && { height }) });
  }
  if (node.type === "video" || node.type === "audio") {
    const played = { ...node.playback, ...defined(playback ?? {}) };
    if (played.to !== null && played.to <= played.from) throw new ToolError("to has to be later than from.");
    const box = { ...defined(common), height: height ?? node.height, playback: played };
    if (node.type === "audio") return { ...node, ...box, across: across ?? node.across, hidden: hidden ?? node.hidden };
    return { ...node, ...box, fit: fit ?? node.fit, crop: crop === undefined ? node.crop : crop, ...(cornerRadius !== undefined && { cornerRadii: corners(cornerRadius) }) };
  }
  const next = { ...node, ...defined(common) };
  if (next.type === "text") return fitText(withRich(styleLetters(text === undefined ? next : withText(next, text), defined(style ?? {})), { spans, levels }));
  if (next.type === "path") return { ...next, height: height ?? next.height, ...(fill !== undefined && { fill: toFill(fill) }), ...(stroke !== undefined && { stroke }) };
  const box = { ...next, height: height ?? next.height, ...(cornerRadius !== undefined && { cornerRadii: corners(cornerRadius) }) };
  if (box.type === "image") return { ...box, fit: fit ?? box.fit, crop: crop === undefined ? box.crop : crop };
  return { ...box, ...(fill !== undefined && { fill: toFill(fill) }), ...(stroke !== undefined && { stroke }) };
}

const { nodeId: _nodeId, id: _id, kind, preset, ...animationOptions } = animationSchema.shape;
const animationInput = z.strictObject({ objectId: id, kind, preset, ...z.object(animationOptions).partial().shape })
  .refine((a) => a.preset === "keyframes" || presetsOf(a.kind).includes(a.preset), "This preset does not belong to this kind.");

// Access to the document

function document(): PlanaDocument {
  const doc = currentDocument(documentStore.getState());
  if (!doc) throw new ToolError("No presentation is open. Ask the user to open one, or use create_project.");
  return doc;
}

function slideOf(doc: PlanaDocument, slideId: string): Slide {
  const slide = Object.hasOwn(doc.slides, slideId) ? doc.slides[slideId] : undefined;
  if (!slide) throw new ToolError(`There is no slide ${slideId}. See get_project.`);
  return slide;
}

/** One that is played. Masters are not. */
function playedOf(doc: PlanaDocument, slideId: string): Slide {
  const slide = slideOf(doc, slideId);
  if (isMaster(doc, slideId)) throw new ToolError(`${slideId} is a master. Masters are not in the slide list and not in the flow.`);
  return slide;
}

function editable(slide: Slide, ids: readonly string[]): void {
  for (const objectId of ids) {
    const node = slide.nodes.find((n) => n.id === objectId);
    if (!node) throw new ToolError(`There is no object ${objectId} on this slide. See get_slide.`);
    if (node.locked) throw new ToolError(`The user has locked the object ${objectId}.`);
  }
}

const revisions = new WeakMap<PlanaDocument, number>();
let lastRevision = 0;
function revisionOf(doc: PlanaDocument): number {
  let revision = revisions.get(doc);
  if (revision === undefined) revisions.set(doc, (revision = ++lastRevision));
  return revision;
}

const ifRevision = z.number().int().optional().describe("Fails when the presentation has changed since this revision was returned");
const revision = z.number().int();
const changed = z.object({ revision, ids: z.array(z.string()).optional() });

/** Applies a change to the newest state. Errors thrown inside leave it untouched. */
function edit(context: ToolContext, change: (doc: PlanaDocument) => PlanaDocument, expected?: number): number {
  const before = document();
  if (expected !== undefined && revisionOf(before) !== expected)
    throw new ToolError("The presentation has changed in the meantime. Read it again before you edit it.");
  applyChange("hAi", change, context.mergeKey);
  return revisionOf(document());
}

/** Shows what was just edited, unless the user is working with a selection. */
function highlight(slideId: string, ids: readonly string[]): void {
  const s = editorStore.getState();
  if (s.view === "slide" && s.slideId === slideId && s.selection.length === 0) select(ids);
}

type FontInput = { text?: string | undefined; style?: z.infer<typeof style> | undefined };
/** The cells of a new table, whose first row and column may be bold. */
const tableFonts = (o: ObjectInput): FontInput[] => {
  if (o.type === "text") return [o];
  if (o.type === "chart") return [{ text: [...o.categories, ...o.series.map((s) => s.name), "0123456789"].join(""), style: o.style }];
  if (o.type !== "table") return [];
  const words = o.cells.flat().join("");
  return [400, 700].map((fontWeight) => ({ text: words, style: { fontWeight, ...o.style } }));
};
const fontsFor = (inputs: readonly FontInput[]) =>
  loadFonts(inputs.filter((i) => i.text).map((i) => createText("", i.text ?? "", { x: 0, y: 0, width: 1, height: 0 }, defined(i.style ?? {}))));

const changeFlow = (context: ToolContext, change: (doc: PlanaDocument) => PlanaDocument["flow"], expected?: number) =>
  edit(context, (doc) => {
    const next = change(doc);
    return next === doc.flow ? doc : { ...doc, flow: next };
  }, expected);

const edgeOutput = z.object({ id: z.string(), from: z.string(), to: z.string(), isDefault: z.boolean(), allowLoop: z.boolean(), transition: transitionSchema });

export const TOOLS: readonly Tool[] = [
  define({
    name: "get_project", title: "Get project", permission: "read", readOnly: true, resource: "planaslyde://project",
    description: "Overview of the open presentation: size, slides in list order, what the user has selected. Call this first.",
    input: z.strictObject({}),
    output: z.object({
      revision, title: z.string(), slideSize: z.object({ width: z.number(), height: z.number() }), unsavedChanges: z.boolean(), startSlideId: z.string().nullable(),
      slides: z.array(z.object({ id: z.string(), name: z.string(), objects: z.number() })),
      masters: z.array(z.object({ id: z.string(), name: z.string(), usedBy: z.array(z.string()) })),
      components: z.array(z.object({ id: z.string(), name: z.string(), width: z.number(), height: z.number() })),
      selection: z.object({ slideId: z.string().nullable(), objectIds: z.array(z.string()) }),
    }),
    run: () => {
      const doc = document();
      const { slideId, selection } = editorStore.getState();
      return {
        value: {
          revision: revisionOf(doc), title: doc.title, slideSize: doc.slideSize, unsavedChanges: hasUnsavedChanges(documentStore.getState()), startSlideId: doc.flow.startSlideId,
          slides: doc.slideOrder.map((s) => ({ id: s, name: doc.slides[s]?.name ?? "", objects: doc.slides[s]?.nodes.length ?? 0 })),
          masters: doc.masters.map((m) => ({ id: m, name: doc.slides[m]?.name ?? "", usedBy: doc.slideOrder.filter((s) => doc.slides[s]?.masterId === m) })),
          components: Object.values(doc.components).map((c) => {
            const { width = 0, height = 0 } = unionBounds(c.nodes.map(boundsOf)) ?? {};
            return { id: c.id, name: c.name, width, height };
          }),
          selection: { slideId, objectIds: [...selection] },
        },
      };
    },
  }),
  define({
    name: "get_slide", title: "Get slide", permission: "read", readOnly: true, resource: "planaslyde://slides/{slideId}",
    description: "All objects of one slide with position, text and style, the speaker notes, and its animations in playback order. Later objects lie on top. groups lists the ids of the groups an object is in, the outermost first. d is the outline of a path as SVG path data, from the top left corner of the object. Objects of the master are listed on the master (masterId), not here. stacks are groups with automatic layout. part tells the component an object belongs to.",
    input: z.strictObject({ slideId: id }),
    output: z.object({ revision, id: z.string(), name: z.string(), background: paintSchema, pattern: patternSchema, notes: z.string(), masterId: z.string().nullable(), masterBackground: z.boolean(), stacks: z.array(stackSchema), objects: z.array(z.looseObject({ id: z.string(), type: z.string() })), animations: z.array(animationSchema) }),
    run: ({ slideId }) => {
      const doc = document();
      const { nodes, ...slide } = slideOf(doc, slideId);
      // The points of a path are of no use to a reader, and there can be thousands of them.
      const objects = nodes.map((n) => {
        if (n.type !== "path") return n;
        const { paths: _paths, ...rest } = n;
        const d = pathData(localPath(n));
        return { ...rest, d: d.length > 2000 ? `${d.slice(0, 2000)}…` : d };
      });
      return { value: { revision: revisionOf(doc), ...slide, objects } };
    },
  }),
  define({
    name: "get_slide_preview", title: "Preview slide", permission: "preview", readOnly: true,
    description: "A picture of the slide exactly as it is presented. Use it to judge the design after editing.",
    input: z.strictObject({ slideId: id, width: z.number().int().min(64).max(1920).default(960), format: z.enum(["png", "webp"]).default("webp") }),
    output: z.object({ slideId: z.string(), width: z.number() }),
    run: async ({ slideId, width, format }) => {
      const doc = document();
      const mimeType = `image/${format}` as const;
      const data = await slideImage(composeSlide(doc, slideOf(doc, slideId)), doc, width, mimeType);
      if (!data) throw new ToolError("The canvas is not ready yet. Try again shortly.");
      return { value: { slideId, width }, image: { data, mimeType } };
    },
  }),
  define({
    name: "get_design", title: "Get design", permission: "read", readOnly: true, resource: "planaslyde://design",
    description: "The colors, fonts and font sizes that the presentation uses, the most frequent first, so that new slides match the others. Also the installed fonts, and the names of all animation presets and transitions.",
    input: z.strictObject({}),
    output: z.object({
      colors: z.array(z.object({ value: z.string(), count: z.number() })), fonts: z.array(z.object({ value: z.string(), count: z.number() })), fontSizes: z.array(z.object({ value: z.number(), count: z.number() })),
      installedFonts: z.array(z.string()), animations: z.object({ in: z.array(z.string()), emphasis: z.array(z.string()), out: z.array(z.string()) }), transitions: z.array(z.string()),
    }),
    run: async () => ({
      value: {
        ...designOf(document()), installedFonts: await installedFonts(),
        animations: { in: [...presetsOf("in")], emphasis: [...presetsOf("emphasis")], out: [...presetsOf("out")] }, transitions: [...TRANSITION_TYPES],
      },
    }),
  }),
  define({
    name: "check_slides", title: "Check slides", permission: "read", readOnly: true, resource: "planaslyde://checks",
    description: "Finds text that leaves the slide, overlapping texts, weak contrast, tiny text, unreachable slides and endless loops. Checks everything when slideIds is missing.",
    input: z.strictObject({ slideIds: z.array(id).max(LIMITS.slides).optional() }),
    output: z.object({
      slides: z.array(z.object({ slideId: z.string(), issues: z.array(z.object({ kind: z.string(), objectId: z.string(), otherId: z.string().optional(), detail: z.string() })) })),
      flow: z.array(z.object({ kind: z.string(), slideId: z.string(), edgeId: z.string().optional() })),
    }),
    run: ({ slideIds }) => {
      const doc = document();
      slideIds?.forEach((s) => slideOf(doc, s));
      const slides = (slideIds ?? doc.slideOrder).map((slideId) => ({ slideId, issues: checkSlide(doc, slideId) })).filter((s) => s.issues.length > 0);
      return { value: { slides, flow: flow.flowIssues(doc.flow, doc.slideOrder) } };
    },
  }),
  define({
    name: "create_project", title: "Create project", permission: "project",
    description: "Closes the open presentation and starts an empty one with a single slide. Refused while there are unsaved changes.",
    input: z.strictObject({ title: z.string().trim().min(1).max(200), width: z.number().int().min(LIMITS.slideSize.min).max(LIMITS.slideSize.max).default(1920), height: z.number().int().min(LIMITS.slideSize.min).max(LIMITS.slideSize.max).default(1080) }),
    output: z.object({ revision, slideId: z.string() }),
    run: async ({ title, width, height }) => {
      if (hasUnsavedChanges(documentStore.getState())) throw new ToolError("The open presentation has unsaved changes. Ask the user to save it first.");
      await newProject({ width, height }, "blank");
      applyChange("hAi", (doc) => ({ ...doc, title }));
      const doc = document();
      return { value: { revision: revisionOf(doc), slideId: doc.slideOrder[0] ?? "" } };
    },
  }),
  define({
    name: "save_project", title: "Save project", permission: "project",
    description: "Overwrites the file the presentation was opened from. A new presentation has to be saved by the user once.",
    input: z.strictObject({}),
    output: z.object({ saved: z.boolean() }),
    run: async () => {
      document();
      if (documentStore.getState().path === null) throw new ToolError("The presentation has no file yet. Ask the user to save it once.");
      if (!(await saveProject())) throw new ToolError("Saving failed. The user sees the reason in the app.");
      return { value: { saved: true } };
    },
  }),
  define({
    name: "add_slides", title: "Add slides", permission: "slides",
    description: "Adds slides with their objects, in order, after the given slide or at the end. They are also inserted into the playback flow. Returns the slide ids.",
    input: z.strictObject({
      afterSlideId: id.optional(), ifRevision,
      slides: z.array(z.strictObject({ name: z.string().max(200).optional(), background: paint.optional(), pattern: pattern.optional(), notes: notes.optional(), objects: z.array(objectInput).max(500).default([]) })).min(1).max(100),
    }),
    output: changed,
    run: async (args, context) => {
      await fontsFor(args.slides.flatMap((s) => s.objects.flatMap(tableFonts)));
      const icons = args.slides.some((s) => s.objects.some((o) => o.type === "icon")) ? await loadIcons() : null;
      const ids: string[] = [];
      const rev = edit(context, (start) => {
        let doc = start;
        let after = args.afterSlideId === undefined ? (doc.slideOrder.at(-1) ?? null) : playedOf(doc, args.afterSlideId).id;
        if (doc.slideOrder.length + args.slides.length > LIMITS.slides) throw new ToolError(`A presentation can have at most ${LIMITS.slides} slides.`);
        for (const s of args.slides) {
          const slide = { ...createSlide(s.name ?? `${t("slide")} ${doc.slideOrder.length + 1}`), ...(s.background && { background: toPaint(s.background) }), pattern: { ...DEFAULT_PATTERN, ...defined(s.pattern ?? {}) }, notes: s.notes ?? "", nodes: s.objects.map((o) => build(o, icons)) };
          doc = commands.insertSlide(doc, slide, after);
          after = slide.id;
          ids.push(slide.id);
        }
        return doc;
      }, args.ifRevision);
      return { value: { revision: rev, ids } };
    },
  }),
  define({
    name: "update_slide", title: "Update slide", permission: "slides",
    description: "Changes the name, the background, its pattern (none, dots or grid), the speaker notes or the position in the slide list (index from 0). The audience never sees the notes.",
    input: z.strictObject({ slideId: id, name: z.string().max(200).optional(), background: paint.optional(), pattern: pattern.optional(), notes: notes.optional(), index: z.number().int().min(0).optional(), ifRevision }),
    output: changed,
    run: ({ slideId, name, background, pattern, notes, index, ifRevision }, context) => ({
      value: {
        revision: edit(context, (doc) => {
          slideOf(doc, slideId);
          const next = commands.updateSlide(doc, slideId, (s) => ({ ...s, name: name ?? s.name, background: background ? toPaint(background) : s.background, masterBackground: s.masterBackground && !background && !pattern, pattern: { ...s.pattern, ...defined(pattern ?? {}) }, notes: notes ?? s.notes }));
          return index === undefined ? next : commands.moveSlide(next, slideId, index);
        }, ifRevision),
      },
    }),
  }),
  define({
    name: "duplicate_slide", title: "Duplicate slide", permission: "slides",
    description: "Copies a slide and puts the copy after it.",
    input: z.strictObject({ slideId: id }),
    output: changed,
    run: ({ slideId }, context) => {
      let copyId = "";
      const rev = edit(context, (doc) => {
        const slide = playedOf(doc, slideId);
        const copy = commands.cloneSlide(slide, slide.name + t("copySuffix"));
        copyId = copy.id;
        return commands.insertSlide(doc, copy, slideId);
      });
      return { value: { revision: rev, ids: [copyId] } };
    },
  }),
  define({
    name: "delete_slides", title: "Delete slides", permission: "deleteSlides", destructive: true,
    description: "Deletes slides and reconnects the flow around them. At least one slide has to remain.",
    input: z.strictObject({ slideIds: z.array(id).min(1).max(LIMITS.slides), ifRevision }),
    output: changed,
    run: ({ slideIds, ifRevision }, context) => ({
      value: {
        revision: edit(context, (doc) => {
          slideIds.forEach((s) => playedOf(doc, s));
          if (new Set(slideIds).size >= doc.slideOrder.length) throw new ToolError("At least one slide has to remain.");
          return slideIds.reduce(commands.removeSlide, doc);
        }, ifRevision),
      },
    }),
  }),
  define({
    name: "add_objects", title: "Add objects", permission: "objects",
    description: "Adds texts, shapes, free paths, icons, tables and charts on top of a slide, in order. Returns the object ids.",
    input: z.strictObject({ slideId: id, objects: z.array(objectInput).min(1).max(500), ifRevision }),
    output: changed,
    run: async ({ slideId, objects, ifRevision }, context) => {
      await fontsFor(objects.flatMap(tableFonts));
      const icons = objects.some((o) => o.type === "icon") ? await loadIcons() : null;
      let ids: string[] = [];
      const rev = edit(context, (doc) => {
        const slide = slideOf(doc, slideId);
        if (slide.nodes.length + objects.length > LIMITS.nodesPerSlide) throw new ToolError(`A slide can have at most ${LIMITS.nodesPerSlide} objects.`);
        const nodes = objects.map((o) => build(o, icons));
        ids = nodes.map((n) => n.id);
        return commands.addNodes(doc, slideId, nodes);
      }, ifRevision);
      highlight(slideId, ids);
      return { value: { revision: rev, ids } };
    },
  }),
  define({
    name: "find_icons", title: "Find icons", permission: "read", readOnly: true,
    description: "Searches the built-in icons by English or Japanese words, for example \"rocket\" or \"電話\". Returns names for add_objects.",
    input: z.strictObject({ query: z.string().min(1).max(100), limit: z.number().int().min(1).max(100).optional().describe("Default 20") }),
    output: z.object({ names: z.array(z.string()) }),
    run: async ({ query, limit = 20 }) => ({ value: { names: findIcons(await loadIcons(), query).slice(0, limit).map((i) => i.name) } }),
  }),
  define({
    name: "add_image", title: "Add image", permission: "assets",
    description: "Adds a PNG, JPEG, WebP, GIF or SVG picture given as base64. Pictures with several frames move during the presentation. Video and audio can only be added by the user. Without height, the proportions are kept.",
    input: z.strictObject({ slideId: id, data: z.string().min(1).describe("Base64, without a data: prefix"), name: z.string().max(200).default("image"), x: coordinate, y: coordinate, width: length, height: length.optional(), cornerRadius: radius.optional() }),
    output: changed,
    run: async ({ slideId, data, name, x, y, width, height, cornerRadius }, context) => {
      slideOf(document(), slideId);
      let bytes: Uint8Array<ArrayBuffer>;
      try {
        bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      } catch {
        throw new ToolError("The data is not valid base64.");
      }
      const info = await importImage(new File([bytes], name)).catch((e: unknown) => {
        throw new ToolError(e instanceof UnsupportedImageError ? `Only ${IMAGE_MIME_TYPES.join(", ")} are supported.` : "The picture could not be decoded.");
      });
      const node = createImage(info, { x, y, width, height: height ?? (width * info.height) / info.width });
      const rev = edit(context, (doc) => {
        slideOf(doc, slideId);
        return commands.addNodes(commands.addAsset(doc, info), slideId, [cornerRadius === undefined ? node : { ...node, cornerRadii: corners(cornerRadius) }]);
      });
      highlight(slideId, [node.id]);
      return { value: { revision: rev, ids: [node.id] } };
    },
  }),
  define({
    name: "update_objects", title: "Update objects", permission: "objects",
    description: "Changes objects of one slide. Only the given properties change; style is merged. For tables, cells changes single cells, and style without cells applies to all of them; use edit_table for rows, columns and merging. For charts, categories and series replace the old ones. playback says how a video or audio object is played.",
    input: z.strictObject({ slideId: id, objects: z.array(objectPatch).min(1).max(500), ifRevision }),
    output: changed,
    run: async ({ slideId, objects, ifRevision }, context) => {
      const current = slideOf(document(), slideId);
      await fontsFor(objects.flatMap((o): FontInput[] => (o.cells ?? []).flatMap((c) => [400, 700].map((fontWeight) => ({ text: c.text, style: { fontWeight, ...c.style } })))));
      await fontsFor(objects.map((o) => {
        const node = current.nodes.find((n) => n.id === o.id);
        return node?.type === "text" ? { text: o.text ?? node.text, style: { ...node.style, ...o.style } } : {};
      }));
      const ids = objects.map((o) => o.id);
      const rev = edit(context, (doc) => {
        editable(slideOf(doc, slideId), ids);
        return objects.reduce((d, patch) => commands.updateNodes(d, slideId, [patch.id], (n) => patchNode(n, patch)), doc);
      }, ifRevision);
      highlight(slideId, ids);
      return { value: { revision: rev, ids } };
    },
  }),
  define({
    name: "edit_table", title: "Edit table", permission: "objects",
    description: "Changes the structure of a table. insert adds count empty rows or columns before index (index = their number adds at the end). delete removes count of them from index on. merge makes one cell of a range and joins the texts, split undoes it; both use row, column, rowSpan and colSpan. Everything counts from 0. Returns the new size.",
    input: z.strictObject({
      slideId: id, objectId: id, ifRevision,
      change: z.discriminatedUnion("action", [
        z.strictObject({ action: z.enum(["insert", "delete"]), axis: z.enum(["row", "column"]), index: z.number().int().min(0), count: z.number().int().min(1).max(LIMITS.tableRows).default(1) }),
        z.strictObject({ action: z.enum(["merge", "split"]), row: z.number().int().min(0), column: z.number().int().min(0), rowSpan: z.number().int().min(1).default(1), colSpan: z.number().int().min(1).default(1) }),
      ]),
    }),
    output: z.object({ revision, rows: z.number(), columns: z.number() }),
    run: ({ slideId, objectId, change, ifRevision }, context) => {
      let size = { rows: 0, columns: 0 };
      const rev = edit(context, (doc) => {
        const slide = slideOf(doc, slideId);
        editable(slide, [objectId]);
        return commands.updateNodes(doc, slideId, [objectId], (n) => {
          if (n.type !== "table") throw new ToolError(`The object ${objectId} is not a table.`);
          const [rows, columns] = [n.rows.length, n.columns.length];
          let next: TableNode;
          if ("axis" in change) {
            const { axis, index, count } = change;
            const length = axis === "row" ? rows : columns;
            if (index + (change.action === "delete" ? count : 0) > length) throw new ToolError(`The table has only ${rows} rows and ${columns} columns.`);
            if (change.action === "delete" && count === length) throw new ToolError("At least one row and one column has to remain. Use delete_objects to remove the table.");
            if (change.action === "insert" && !table.canInsert(n, axis, count)) throw new ToolError(`A table can have at most ${LIMITS.tableRows} rows, ${LIMITS.tableColumns} columns and ${LIMITS.tableCells} cells.`);
            next = change.action === "insert" ? table.insertLines(n, axis, index, count) : table.removeLines(n, axis, index, index + count - 1);
          } else {
            const { row, column, rowSpan, colSpan } = change;
            if (row + rowSpan > rows || column + colSpan > columns) throw new ToolError(`The table has only ${rows} rows and ${columns} columns.`);
            const range = table.wholeCells(n, { row, column }, { row: row + rowSpan - 1, column: column + colSpan - 1 });
            next = change.action === "merge" ? table.mergeCells(n, range) : table.splitCells(n, range);
          }
          size = { rows: next.rows.length, columns: next.columns.length };
          return fitText(next);
        });
      }, ifRevision);
      highlight(slideId, [objectId]);
      return { value: { revision: rev, ...size } };
    },
  }),
  define({
    name: "arrange_objects", title: "Arrange objects", permission: "objects",
    description: "Aligns objects to each other (a single one to the slide), spaces three or more evenly, changes the stacking order, or combines them into a group that the user moves as one. Complete groups are arranged as one object.",
    input: z.strictObject({ slideId: id, objectIds: z.array(id).min(1).max(500), action: z.enum(["left", "center", "right", "top", "middle", "bottom", "distributeX", "distributeY", "front", "forward", "backward", "back", "group", "ungroup"]) }),
    output: changed,
    run: ({ slideId, objectIds, action }, context) => {
      const rev = edit(context, (doc) => {
        editable(slideOf(doc, slideId), objectIds);
        switch (action) {
          case "distributeX":
          case "distributeY":
            return commands.distributeNodes(doc, slideId, objectIds, action === "distributeX" ? "x" : "y");
          case "front":
          case "forward":
          case "backward":
          case "back":
            return commands.restack(doc, slideId, objectIds, action);
          case "group":
            return groupNodes(doc, slideId, objectIds);
          case "ungroup":
            return ungroup(doc, slideId, objectIds);
          default:
            return commands.alignNodes(doc, slideId, objectIds, action);
        }
      });
      highlight(slideId, objectIds);
      return { value: { revision: rev } };
    },
  }),
  define({
    name: "set_auto_layout", title: "Set automatic layout", permission: "objects",
    description: "Lines up the members of a group in a row or column and keeps them lined up when they change, grow or go. The objects have to be one whole group, or become one. With backdrop, the lowest member lies behind the others and is always as large as they need plus padding, like a card or a button. direction none turns it off.",
    input: z.strictObject({ slideId: id, objectIds: z.array(id).min(1).max(500), direction: z.enum([...STACK_DIRECTIONS, "none"]), gap: stackSchema.shape.gap.optional(), align: stackSchema.shape.align.optional(), backdrop: z.boolean().optional(), padding: stackSchema.shape.padding.optional() }),
    output: changed,
    run: ({ slideId, objectIds, direction, ...options }, context) => {
      const rev = edit(context, (doc) => {
        editable(slideOf(doc, slideId), objectIds);
        const next = selectedGroup(slideOf(doc, slideId).nodes, objectIds) === null ? groupNodes(doc, slideId, objectIds) : doc;
        const slide = slideOf(next, slideId);
        const group = selectedGroup(slide.nodes, objectIds);
        if (group === null) throw new ToolError("These objects are not one group and cannot become one.");
        const stack = slide.stacks.find((s) => s.group === group) ?? suggestStack(slide.nodes, group);
        return commands.updateSlide(next, slideId, (s) => withStack(s, group, direction === "none" ? null : { ...stack, ...defined(options), direction }));
      });
      highlight(slideId, objectIds);
      return { value: { revision: rev } };
    },
  }),
  define({
    name: "create_component", title: "Create component", permission: "objects",
    description: "Makes a component of one object or one whole group. The objects become its first use. Returns the component id.",
    input: z.strictObject({ slideId: id, objectIds: z.array(id).min(1).max(500), name: z.string().trim().min(1).max(200) }),
    output: changed,
    run: ({ slideId, objectIds, name }, context) => {
      let made: string[] = [];
      const rev = edit(context, (doc) => {
        editable(slideOf(doc, slideId), objectIds);
        if (Object.keys(doc.components).length >= LIMITS.components) throw new ToolError(`A presentation can have at most ${LIMITS.components} components.`);
        const next = createComponent(doc, slideId, objectIds, name);
        made = Object.keys(next.components).filter((c) => !doc.components[c]);
        if (made.length === 0) throw new ToolError("The objects have to be one whole group. See arrange_objects.");
        return next;
      });
      return { value: { revision: rev, ids: made } };
    },
  }),
  define({
    name: "add_component", title: "Add component", permission: "objects",
    description: "Puts a component on a slide with its middle at x and y. Change its texts afterwards with update_objects. Returns the ids of its objects.",
    input: z.strictObject({ slideId: id, componentId: id, x: coordinate, y: coordinate }),
    output: changed,
    run: ({ slideId, componentId, x, y }, context) => {
      let ids: string[] = [];
      const rev = edit(context, (doc) => {
        slideOf(doc, slideId);
        const component = Object.hasOwn(doc.components, componentId) ? doc.components[componentId] : undefined;
        if (!component) throw new ToolError(`There is no component ${componentId}. See get_project.`);
        const { nodes, stacks } = placeComponent(component, { x, y });
        ids = nodes.map((n) => n.id);
        return commands.addNodes(doc, slideId, nodes, stacks);
      });
      highlight(slideId, ids);
      return { value: { revision: rev, ids } };
    },
  }),
  define({
    name: "update_component", title: "Update component", permission: "objects",
    description: "Makes one use of a component, as it is now, the new look of the component. All other uses follow, but keep the texts and styles that were changed on them. objectIds is any object of that use.",
    input: z.strictObject({ slideId: id, objectIds: z.array(id).min(1).max(500), ifRevision }),
    output: changed,
    run: ({ slideId, objectIds, ifRevision }, context) => ({
      value: {
        revision: edit(context, (doc) => {
          if (!instanceOf(doc, slideOf(doc, slideId), objectIds)) throw new ToolError("These objects are not part of one use of a component.");
          const locked = lockedElsewhere(doc, slideId, objectIds);
          if (locked) throw new ToolError(`The user has locked the object ${locked.id} in another use of this component.`);
          return fitChanged(doc, updateComponent(doc, slideId, objectIds));
        }, ifRevision),
      },
    }),
  }),
  define({
    name: "create_master", title: "Create master", permission: "slides",
    description: "Creates a master: objects and a background that many slides share. Its objects lie below those of the slides. Add and change them like on any slide, with the returned id as slideId. In its texts, {page}, {pages} and {title} are filled in for each slide. Use set_master to use it.",
    input: z.strictObject({ name: z.string().trim().min(1).max(200), background: paint.optional(), pattern: pattern.optional() }),
    output: changed,
    run: ({ name, background, pattern }, context) => {
      const master = { ...createSlide(name), ...(background && { background: toPaint(background) }), pattern: { ...DEFAULT_PATTERN, ...defined(pattern ?? {}) } };
      const rev = edit(context, (doc) => {
        if (doc.masters.length >= LIMITS.masters) throw new ToolError(`A presentation can have at most ${LIMITS.masters} masters.`);
        return addMaster(doc, master);
      });
      return { value: { revision: rev, ids: [master.id] } };
    },
  }),
  define({
    name: "set_master", title: "Set master", permission: "slides",
    description: "Chooses the master of slides, or of all when slideIds is missing. masterId null means none. background tells whether the slides also show the background of the master.",
    input: z.strictObject({ masterId: id.nullable(), slideIds: z.array(id).min(1).max(LIMITS.slides).optional(), background: z.boolean().default(true), ifRevision }),
    output: changed,
    run: ({ masterId, slideIds, background, ifRevision }, context) => ({
      value: {
        revision: edit(context, (doc) => {
          if (masterId !== null && !isMaster(doc, masterId)) throw new ToolError(`There is no master ${masterId}. See get_project.`);
          slideIds?.forEach((s) => playedOf(doc, s));
          return applyMaster(doc, slideIds ?? doc.slideOrder, masterId, masterId !== null && background);
        }, ifRevision),
      },
    }),
  }),
  define({
    name: "delete_master", title: "Delete master", permission: "deleteSlides", destructive: true,
    description: "Deletes a master. The slides that used it keep their own objects.",
    input: z.strictObject({ masterId: id, ifRevision }),
    output: changed,
    run: ({ masterId, ifRevision }, context) => ({
      value: {
        revision: edit(context, (doc) => {
          if (!isMaster(doc, masterId)) throw new ToolError(`There is no master ${masterId}. See get_project.`);
          return removeMaster(doc, masterId);
        }, ifRevision),
      },
    }),
  }),
  define({
    name: "delete_objects", title: "Delete objects", permission: "deleteObjects", destructive: true,
    description: "Deletes objects of one slide.",
    input: z.strictObject({ slideId: id, objectIds: z.array(id).min(1).max(LIMITS.nodesPerSlide), ifRevision }),
    output: changed,
    run: ({ slideId, objectIds, ifRevision }, context) => ({
      value: {
        revision: edit(context, (doc) => {
          editable(slideOf(doc, slideId), objectIds);
          return commands.removeNodes(doc, slideId, objectIds);
        }, ifRevision),
      },
    }),
  }),
  define({
    name: "set_animations", title: "Set animations", permission: "objects",
    description: "Animates objects of one slide, in playback order. replace removes the existing animations first, append adds to them. kind in: appear fade move fly zoom wipe spin blur draw; out: the same; emphasis: pulse shake wiggle flash float turn grow travel tint. draw traces the outline of shapes and paths. tint changes to color. unit line, word or letter lets the parts of a text move one after the other; duration is the time for all of them and stagger the offset. trigger click waits for the presenter, with starts together with the previous one, after follows it. Leave options out to get good defaults. Use few animations, and only where they help to follow the talk.",
    input: z.strictObject({ slideId: id, mode: z.enum(["replace", "append"]), animations: z.array(animationInput).max(500), ifRevision }),
    output: changed,
    run: ({ slideId, mode, animations, ifRevision }, context) => {
      let ids: string[] = [];
      const rev = edit(context, (doc) => {
        const slide = slideOf(doc, slideId);
        // Replacing also takes the animations of the others away.
        editable(slide, [...animations.map((a) => a.objectId), ...(mode === "replace" ? slide.animations.map((a) => a.nodeId) : [])]);
        const added = animations.map(({ objectId, kind, preset, ...options }) => ({ ...createAnimation(objectId, kind, preset), ...defined(options) }));
        ids = added.map((a) => a.id);
        const list = [...(mode === "append" ? slide.animations : []), ...added];
        if (list.length > LIMITS.animationsPerSlide) throw new ToolError(`A slide can have at most ${LIMITS.animationsPerSlide} animations.`);
        return commands.updateSlide(doc, slideId, (s) => ({ ...s, animations: list }));
      }, ifRevision);
      return { value: { revision: rev, ids } };
    },
  }),
  define({
    name: "get_flow", title: "Get flow", permission: "read", readOnly: true, resource: "planaslyde://flow",
    description: "Positions of the slides on the flow canvas and the connections between them, with their transitions. Playback follows the default connections from the start slide.",
    input: z.strictObject({}),
    output: z.object({ revision, startSlideId: z.string().nullable(), background: z.string(), positions: z.record(z.string(), z.object({ x: z.number(), y: z.number() })), connections: z.array(edgeOutput) }),
    run: () => {
      const doc = document();
      const { edges, ...rest } = doc.flow;
      return { value: { revision: revisionOf(doc), ...rest, connections: edges } };
    },
  }),
  define({
    name: "get_flow_preview", title: "Preview flow", permission: "preview", readOnly: true,
    description: "A picture of the flow canvas: all slides in their places, numbered as in the slide list, with their connections. Default connections are drawn solid, others dashed. The start slide has a thick border.",
    input: z.strictObject({ width: z.number().int().min(256).max(1920).default(1280), format: z.enum(["png", "webp"]).default("webp") }),
    output: z.object({ width: z.number() }),
    run: async ({ width, format }) => {
      const mimeType = `image/${format}` as const;
      const data = await flowImage(document(), width, mimeType);
      if (!data) throw new ToolError("The canvas is not ready yet. Try again shortly.");
      return { value: { width }, image: { data, mimeType } };
    },
  }),
  define({
    name: "export_presentation", title: "Export", permission: "export",
    description: "Exports the presentation. The user chooses the place in a dialog, so this returns at once. Call it with action status to learn how far it is. Only one export runs at a time.",
    input: z.strictObject({
      action: z.enum(["start", "status"]).default("start"), format: z.enum(["pdf", "png", "pptx", "mp4", "webm", "gif"]).default("pdf"),
      slides: z.enum(["all", "current"]).default("all").describe("current: the slide that the user sees"),
      detail: z.enum(["standard", "high"]).default("standard").describe("Size of the pictures for pdf and png"),
    }),
    output: z.object({ state: z.enum(["idle", "running", "done", "failed"]), done: z.number(), total: z.number() }),
    run: ({ action, format, slides, detail }) => {
      const { exportJob } = editorStore.getState();
      if (action === "status") return { value: exportJob };
      document();
      if (!platform.hasFiles) throw new ToolError("Files can only be written by the desktop app.");
      if (exportJob.state === "running" || editorStore.getState().exportOpen) throw new ToolError("An export is already open.");
      const video = format === "mp4" || format === "webm" || format === "gif";
      editorStore.setState({
        exportOpen: true, exportJob: { state: "running", done: 0, total: 0 },
        exportRequest: { slides, detail, ...(video ? { format: "video", videoFormat: format } : { format }) },
      });
      return { value: { state: "running" as const, done: 0, total: 0 } };
    },
  }),
  define({
    name: "update_flow", title: "Update flow", permission: "flow",
    description: "Sets the start slide, the background seen while the camera moves, or positions of slides. With arrange, all slides are laid out automatically. Slides far apart make longer camera flights.",
    input: z.strictObject({ startSlideId: id.optional(), background: color.optional(), positions: z.array(z.strictObject({ slideId: id, x: coordinate, y: coordinate })).max(LIMITS.slides).optional(), arrange: z.boolean().optional(), ifRevision }),
    output: changed,
    run: ({ startSlideId, background, positions, arrange, ifRevision }, context) => ({
      value: {
        revision: changeFlow(context, (doc) => {
          [startSlideId, ...(positions ?? []).map((p) => p.slideId)].forEach((s) => s && playedOf(doc, s));
          const base = { ...doc.flow, startSlideId: startSlideId ?? doc.flow.startSlideId, background: background ?? doc.flow.background };
          const arranged = arrange ? flow.arrange(base, doc.slideOrder, doc.slideSize) : base;
          return { ...arranged, positions: { ...arranged.positions, ...Object.fromEntries((positions ?? []).map(({ slideId, x, y }) => [slideId, { x, y }])) } };
        }, ifRevision),
      },
    }),
  }),
  define({
    name: "connect_slides", title: "Connect slides", permission: "flow",
    description: "Connects slides for playback. Several connections from one slide are branches the presenter can choose from; one of them is the default. Existing connections are updated. allowLoop marks an intended loop.",
    input: z.strictObject({ connections: z.array(z.strictObject({ from: id, to: id, makeDefault: z.boolean().optional(), allowLoop: z.boolean().optional(), transition: transitionSchema.partial().optional() })).min(1).max(1000), ifRevision }),
    output: changed,
    run: ({ connections, ifRevision }, context) => {
      const ids: string[] = [];
      const rev = changeFlow(context, (doc) => connections.reduce((f, c) => {
        playedOf(doc, c.from);
        playedOf(doc, c.to);
        if (c.from === c.to) throw new ToolError("A slide cannot be connected to itself.");
        let next = flow.connect(f, c.from, c.to);
        const edge = next.edges.find((e) => e.from === c.from && e.to === c.to);
        if (!edge) return next;
        ids.push(edge.id);
        if (c.allowLoop !== undefined || c.transition) next = flow.updateEdge(next, edge.id, { allowLoop: c.allowLoop ?? edge.allowLoop, transition: { ...edge.transition, ...defined(c.transition ?? {}) } });
        return c.makeDefault ? flow.setDefaultEdge(next, edge.id) : next;
      }, doc.flow), ifRevision);
      return { value: { revision: rev, ids } };
    },
  }),
  define({
    name: "disconnect_slides", title: "Disconnect slides", permission: "flow", destructive: true,
    description: "Removes connections. The slides stay.",
    input: z.strictObject({ connectionIds: z.array(id).min(1).max(1000), ifRevision }),
    output: changed,
    run: ({ connectionIds, ifRevision }, context) => ({
      value: {
        revision: changeFlow(context, (doc) => {
          for (const c of connectionIds) if (!doc.flow.edges.some((e) => e.id === c)) throw new ToolError(`There is no connection ${c}. See get_flow.`);
          return connectionIds.reduce(flow.disconnect, doc.flow);
        }, ifRevision),
      },
    }),
  }),
  define({
    name: "set_transitions", title: "Set transitions", permission: "flow",
    description: "Changes the transition of connections, or of all when connectionIds is missing. camera flies across the canvas (lift: how far it pulls back, tilt: roll in degrees), push and wipe use direction. morph moves what is on both slides (same text, or same name and type) from one place to the other. Duration in milliseconds, easing as cubic Bezier control points.",
    input: z.strictObject({ connectionIds: z.array(id).min(1).max(20_000).optional(), transition: transitionSchema.partial(), ifRevision }),
    output: changed,
    run: ({ connectionIds, transition, ifRevision }, context) => ({
      value: {
        revision: changeFlow(context, (doc) => {
          for (const c of connectionIds ?? []) if (!doc.flow.edges.some((e) => e.id === c)) throw new ToolError(`There is no connection ${c}. See get_flow.`);
          const targets = connectionIds && new Set(connectionIds);
          return { ...doc.flow, edges: doc.flow.edges.map((e) => (!targets || targets.has(e.id) ? { ...e, transition: { ...e.transition, ...defined(transition) } } : e)) };
        }, ifRevision),
      },
    }),
  }),
  define({
    name: "history", title: "Undo or redo", permission: "objects",
    description: "Undoes or redoes the last change, but only if it was made by an AI application. Changes of the user are never touched.",
    input: z.strictObject({ action: z.enum(["undo", "redo"]) }),
    output: changed,
    run: ({ action }) => {
      document();
      const { history } = documentStore.getState();
      const entry = action === "undo" ? history?.past.at(-1) : history?.future[0];
      if (entry?.label !== "hAi") throw new ToolError(entry ? "The last change was made by the user." : `There is nothing to ${action}.`);
      (action === "undo" ? undoChange : redoChange)();
      return { value: { revision: revisionOf(document()) } };
    },
  }),
  define({
    name: "transaction", title: "Transaction", permission: "objects",
    description: "begin groups the following changes into one undo step, commit ends the group, rollback undoes it. Changes stay visible to the user while the transaction runs.",
    input: z.strictObject({ action: z.enum(["begin", "commit", "rollback"]) }),
    output: changed,
    run: ({ action }, context) => {
      document();
      context.transaction(action);
      return { value: { revision: revisionOf(document()) } };
    },
  }),
];

/** Descriptions in the form that MCP uses. */
export const describeTools = () =>
  TOOLS.map(({ name, title, description, permission, readOnly, destructive, resource, input, output }) => ({
    name, title, description, permission, readOnly, destructive, resource,
    inputSchema: z.toJSONSchema(input, { io: "input" }),
    outputSchema: z.toJSONSchema(output, { io: "input" }),
  }));
