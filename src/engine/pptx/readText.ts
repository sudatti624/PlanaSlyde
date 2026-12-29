/** Turns the paragraphs of a shape into text boxes. A box has one style here, so paragraphs that differ get boxes of their own. */
import { normalizeSpans } from "../richText";
import { clamp, type Rect } from "../geometry";
import { MAX_LEVEL, type TextNode, type TextSpan, LIMITS, type TextStyle, type TableNode } from "../model";
import { DEFAULT_TEXT_STYLE } from "../factory";
import { colorIn, type Palette } from "./style";
import { find, flag, num, type XmlNode } from "./xml";

/** PowerPoint counts from the height of a line, which is about this many font sizes. */
export const NATURAL_LINE = 1.2;
const PT = 12_700;

interface Props {
  size: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  color: string;
  latin: string;
  japanese: string;
  spacing: number;
  align: TextStyle["align"];
  /** Font sizes, or pixels when it is fixed. */
  line: { factor: number } | { pixels: number };
  before: { factor: number } | { pixels: number };
  list: TextStyle["list"];
}

export interface TextContext { palette: Palette; /** Pixels for one EMU. */ scale: number }
export interface TextBlock { text: string; style: TextStyle; spans: TextSpan[]; levels: number[]; /** Space above, in pixels. */ gap: number }
export interface TextBody { blocks: TextBlock[]; inset: { left: number; top: number; right: number; bottom: number }; valign: TableNode["valign"]; wrap: boolean; upright: boolean }

const JAPANESE = /[\u3000-\u30ff\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]/;

function fontName(name: string, { theme }: Palette): { latin: string; japanese: string } {
  const pair = name.startsWith("+mj") ? theme.major : name.startsWith("+mn") ? theme.minor : null;
  return pair ?? { latin: name, japanese: name };
}

function applyRun(p: Props, node: XmlNode | null, { palette, scale }: TextContext): Props {
  if (!node) return p;
  const next = { ...p };
  const size = num(node, "sz");
  if (size) next.size = (size / 100) * PT * scale;
  next.bold = flag(node, "b") ?? p.bold;
  next.italic = flag(node, "i") ?? p.italic;
  if (node.attrs.u !== undefined) next.underline = node.attrs.u !== "none";
  const spacing = num(node, "spc");
  if (spacing !== null) next.spacing = (spacing / 100) * PT * scale;
  const fill = find(node, "solidFill") ?? find(node, "gradFill", "gsLst", "gs");
  next.color = colorIn(fill, palette)?.color ?? p.color;
  const latin = find(node, "latin")?.attrs.typeface;
  const japanese = find(node, "ea")?.attrs.typeface;
  if (latin) next.latin = fontName(latin, palette).latin;
  if (japanese) next.japanese = fontName(japanese, palette).japanese;
  return next;
}

function spacing(node: XmlNode | null, scale: number): Props["before"] | null {
  const percent = num(find(node, "spcPct"), "val");
  if (percent !== null) return { factor: percent / 100_000 };
  const points = num(find(node, "spcPts"), "val");
  return points === null ? null : { pixels: (points / 100) * PT * scale };
}

const ALIGN: Record<string, TextStyle["align"]> = { l: "left", ctr: "center", r: "right", just: "left", dist: "left" };

/** Also takes the level styles of masters and layouts, which have the same form. */
function applyParagraph(p: Props, node: XmlNode | null, context: TextContext): Props {
  if (!node) return p;
  const next = applyRun({ ...p }, find(node, "defRPr"), context);
  next.align = ALIGN[node.attrs.algn ?? ""] ?? p.align;
  next.line = spacing(find(node, "lnSpc"), context.scale) ?? p.line;
  next.before = spacing(find(node, "spcBef"), context.scale) ?? p.before;
  if (find(node, "buNone")) next.list = "none";
  else if (find(node, "buAutoNum")) next.list = "number";
  else if (find(node, "buChar") ?? find(node, "buBlip")) next.list = "bullet";
  return next;
}

const INITIAL: Omit<Props, "size" | "color"> = {
  bold: false, italic: false, underline: false, latin: "", japanese: "", spacing: 0, align: "left", line: { factor: 1 }, before: { pixels: 0 }, list: "none",
};

/** `styles` lead from the master to the shape. Each has lvl1pPr, lvl2pPr and so on. */
export function readText(body: XmlNode, styles: readonly (XmlNode | null)[], context: TextContext, color: string | null): TextBody {
  const { palette, scale } = context;
  const properties = find(body, "bodyPr");
  const fit = find(properties, "normAutofit");
  const shrink = num(fit, "fontScale", 100_000) / 100_000;
  const tighten = num(fit, "lnSpcReduction", 0) / 100_000;
  const start: Props = { ...INITIAL, latin: palette.theme.minor.latin, japanese: palette.theme.minor.japanese, size: 18 * PT * scale, color: color ?? palette.theme.colors.get(palette.map.tx1 ?? "dk1") ?? "#000000" };
  const chain = [...styles, find(body, "lstStyle")];
  const blocks: (TextBlock & { key: string })[] = [];

  for (const paragraph of body.children.filter((c) => c.name === "p")) {
    const own = find(paragraph, "pPr");
    const level = clamp(num(own, "lvl", 0), 0, 8);
    let base = start;
    for (const s of chain) base = applyParagraph(applyParagraph(base, find(s, "defPPr"), context), find(s, `lvl${level + 1}pPr`), context);
    // A color from the shape is stronger than the ones of the master.
    if (color && !find(body, "lstStyle", `lvl${level + 1}pPr`, "defRPr", "solidFill")) base = { ...base, color };
    base = applyParagraph(base, own, context);

    // The style of most of its letters stands for the paragraph.
    const weights = new Map<string, { props: Props; count: number }>();
    let text = "";
    const pieces: { start: number; end: number; props: Props }[] = [];
    for (const run of paragraph.children) {
      if (run.name === "br") text += "\n";
      if (run.name !== "r" && run.name !== "fld") continue;
      const part = find(run, "t")?.text ?? "";
      const caps = find(run, "rPr")?.attrs.cap === "all";
      const start = text.length;
      text += (caps ? part.toUpperCase() : part).replaceAll("\u000B", "\n");
      const props = applyRun(base, find(run, "rPr"), context);
      if (text.length > start) pieces.push({ start, end: text.length, props });
      const key = JSON.stringify(props);
      const entry = weights.get(key) ?? { props, count: 0 };
      entry.count += part.trim().length;
      weights.set(key, entry);
    }
    const props = [...weights.values()].sort((a, b) => b.count - a.count)[0]?.props ?? applyRun(base, find(paragraph, "endParaRPr"), context);
    const empty = text.trim() === "";
    const size = clamp(props.size * shrink, 1, 2000);
    const line = "factor" in props.line ? (props.line.factor - tighten) * NATURAL_LINE : props.line.pixels / size;
    const name = (JAPANESE.test(text) && props.japanese) || props.latin || props.japanese;
    const style: TextStyle = {
      ...DEFAULT_TEXT_STYLE,
      fontFamily: /^[^"\\\r\n\f]{1,100}$/.test(name.trim()) ? name.trim() : "sans",
      fontSize: Math.round(size * 100) / 100, fontWeight: props.bold ? 700 : 400, italic: props.italic, underline: props.underline, color: props.color,
      align: props.align, lineHeight: clamp(Math.round(line * 1000) / 1000, 0.5, 5), letterSpacing: clamp(Math.round(props.spacing * 100) / 100, -200, 500), list: props.list,
    };
    const gap = blocks.length === 0 ? 0 : "factor" in props.before ? props.before.factor * size * NATURAL_LINE : props.before.pixels;
    const spans = pieces.flatMap(({ start, end, props: p }): TextSpan[] => {
      const own = { ...(p.bold !== props.bold && { fontWeight: p.bold ? 700 : 400 }), ...(p.italic !== props.italic && { italic: p.italic }), ...(p.underline !== props.underline && { underline: p.underline }), ...(p.color !== props.color && { color: p.color }) };
      return Object.keys(own).length > 0 ? [{ start, end, style: own }] : [];
    });
    const levels = Array.from({ length: text.split("\n").length }, () => (props.list === "none" ? 0 : Math.min(level, MAX_LEVEL)));
    const key = JSON.stringify(style);
    const previous = blocks.at(-1);
    // Gaps of less than half a line are not worth another box.
    if (previous && (empty || (previous.key === key && gap < size * 0.5))) {
      const shift = previous.text.length + 1;
      previous.text += `\n${empty ? "" : text}`;
      if (!empty) previous.spans.push(...spans.map((s) => ({ ...s, start: s.start + shift, end: s.end + shift })));
      previous.levels.push(...(empty ? [0] : levels));
    } else blocks.push({ text: empty ? "" : text, style, spans: empty ? [] : spans, levels: empty ? [0] : levels, gap, key });
  }
  const inset = (name: string, usual: number) => num(properties, name, usual) * scale;
  const anchor = properties?.attrs.anchor;
  return {
    // Empty lines at the start only move the rest down.
    blocks: blocks.map(({ text: all, style, spans, levels, gap }) => {
      const text = all.slice(0, LIMITS.textLength).trimEnd();
      return { text, style, spans: normalizeSpans(spans, text.length), levels: levels.some((l) => l > 0) ? levels.slice(0, text.split("\n").length) : [], gap };
    }),
    inset: { left: inset("lIns", 91_440), right: inset("rIns", 91_440), top: inset("tIns", 45_720), bottom: inset("bIns", 45_720) },
    valign: anchor === "ctr" ? "middle" : anchor === "b" ? "bottom" : "top",
    wrap: properties?.attrs.wrap !== "none",
    upright: !/^(vert|vert270|eaVert|wordArtVert|mongolianVert)$/.test(properties?.attrs.vert ?? "horz"),
  };
}

export type MeasureText = (text: Pick<TextNode, "text" | "style" | "spans" | "levels" | "width">) => { /** Of the longest line. */ width: number; height: number };

/** Places the boxes below each other inside of a frame. */
export function placeBlocks(body: TextBody, frame: Rect, measure: MeasureText): (Rect & TextBlock)[] {
  const { inset, valign, wrap } = body;
  const width = Math.max(1, frame.width - inset.left - inset.right);
  let y = 0;
  const boxes = body.blocks.map((b) => {
    const natural = wrap ? width : measure({ ...b, width: LIMITS.coordinate }).width + 1;
    const box = { ...b, width: natural, height: measure({ ...b, width: natural }).height, y: y + b.gap, x: b.style.align === "left" ? 0 : (width - natural) * (b.style.align === "center" ? 0.5 : 1) };
    y = box.y + box.height;
    return box;
  });
  const room = frame.height - inset.top - inset.bottom - y;
  const top = frame.y + inset.top + (valign === "top" ? 0 : valign === "middle" ? room / 2 : room);
  return boxes.filter((b) => b.text !== "").map((b) => ({ ...b, x: frame.x + inset.left + b.x, y: top + b.y }));
}
