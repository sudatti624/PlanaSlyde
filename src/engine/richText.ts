/**
 * Letters that look different from the rest of their text, and the levels of lists.
 * Both are kept beside the text, so every change of the text has to go through here.
 */
import { LIMITS, MAX_LEVEL, type TextNode, type TextSpan, type TextStyle } from "./model";

type SpanStyle = TextSpan["style"];
type Rich = Pick<TextNode, "text" | "spans" | "levels">;

const LETTER_KEYS = ["fontWeight", "italic", "underline", "color"] as const satisfies readonly (keyof SpanStyle)[];
/** The part of a style that single letters can have. */
export function letterStyle(style: Partial<TextStyle>): SpanStyle {
  const out: Partial<Record<keyof SpanStyle, unknown>> = {};
  for (const key of LETTER_KEYS) if (style[key] !== undefined) out[key] = style[key];
  return out as SpanStyle;
}
const isEmpty = (style: SpanStyle) => LETTER_KEYS.every((k) => style[k] === undefined);
const same = (a: SpanStyle, b: SpanStyle) => LETTER_KEYS.every((k) => a[k] === b[k]);

/** In order, without overlaps and gaps in between where nothing differs. Later ones win. */
export function normalizeSpans(spans: readonly TextSpan[], length: number): TextSpan[] {
  const own = spans.map((s) => ({ ...s, start: Math.max(0, s.start), end: Math.min(length, s.end) })).filter((s) => s.start < s.end && !isEmpty(s.style));
  if (own.length === 0) return [];
  const edges = [...new Set(own.flatMap((s) => [s.start, s.end]))].sort((a, b) => a - b);
  const out: TextSpan[] = [];
  edges.slice(0, -1).forEach((start, i) => {
    const end = edges[i + 1] ?? start;
    const style = Object.assign({}, ...own.filter((s) => s.start <= start && s.end >= end).map((s) => s.style)) as SpanStyle;
    if (isEmpty(style)) return;
    const last = out.at(-1);
    if (last?.end === start && same(last.style, style)) last.end = end;
    else out.push({ start, end, style });
  });
  return out.slice(0, LIMITS.textSpans);
}

export interface StyledRun { start: number; end: number; style: TextStyle }

/** The pieces of a part of the text that look the same throughout. */
export function styledRuns({ style, spans }: Pick<TextNode, "style" | "spans">, start: number, end: number): StyledRun[] {
  const runs: StyledRun[] = [];
  let at = start;
  for (const s of spans) {
    if (s.end <= at || s.start >= end) continue;
    if (s.start > at) runs.push({ start: at, end: s.start, style });
    const from = Math.max(at, s.start);
    at = Math.min(end, s.end);
    runs.push({ start: from, end: at, style: { ...style, ...s.style } });
  }
  if (at < end) runs.push({ start: at, end, style });
  return runs;
}

/** What the tools show for a part of the text: the look of its first letter. */
export const styleAt = (node: Pick<TextNode, "style" | "spans">, at: number): TextStyle => styledRuns(node, at, at + 1)[0]?.style ?? node.style;

const without = (spans: readonly TextSpan[], style: Partial<TextStyle>) =>
  spans.map((s) => ({ ...s, style: letterStyle(Object.fromEntries(Object.entries(s.style).filter(([k]) => !(k in style)))) }));

/** Without a part, or when it is the whole text, the text itself changes and single letters follow. */
export function styleLetters<T extends TextNode>(node: T, style: Partial<TextStyle>, part: { start: number; end: number } | null = null): T {
  const letters = letterStyle(style);
  if (!part || part.start >= part.end || (part.start <= 0 && part.end >= node.text.length))
    return { ...node, style: { ...node.style, ...style }, spans: node.spans.length > 0 ? normalizeSpans(without(node.spans, style), node.text.length) : node.spans };
  const rest = Object.fromEntries(Object.entries(style).filter(([k]) => !(k in letters)));
  return { ...node, style: { ...node.style, ...rest }, spans: normalizeSpans([...node.spans, { ...part, style: letters }], node.text.length) };
}

const breaksIn = (text: string) => text.split("\n").length - 1;
const trimmed = (levels: number[]) => levels.slice(0, levels.findLastIndex((l) => l > 0) + 1);

/** Replaces a part of the text. What is new looks like the letters that it replaces, or like the one before. */
export function editText<T extends Rich>(node: T, start: number, end: number, insert: string): T {
  const { text, spans, levels } = node;
  const next = text.slice(0, start) + insert + text.slice(end);
  if (next.length > LIMITS.textLength) return node;
  const shift = insert.length - (end - start);
  const model = end > start ? start : Math.max(0, start - 1);
  const look = spans.find((s) => s.start <= model && s.end > model)?.style;
  const moved = spans.map((s) => ({
    ...s,
    start: s.start < start ? s.start : s.start >= end ? s.start + shift : start + insert.length,
    end: s.end <= start ? s.end : s.end >= end ? s.end + shift : start,
  }));
  if (look && insert) moved.push({ start, end: start + insert.length, style: look });
  const at = breaksIn(text.slice(0, start));
  const removed = breaksIn(text.slice(start, end));
  const level = levels[at] ?? 0;
  const shifted = levels.length === 0 ? levels
    : trimmed([...Array.from({ length: at + 1 }, (_, i) => levels[i] ?? 0), ...Array<number>(breaksIn(insert)).fill(level), ...levels.slice(at + removed + 1)]);
  return { ...node, text: next, spans: spans.length > 0 ? normalizeSpans(moved, next.length) : spans, levels: shifted };
}

/** Another text in place of the old one. Letters that stay where they are keep their look. */
export function withText<T extends Rich>(node: T, text: string): T {
  const old = node.text;
  if (old === text) return node;
  const most = Math.min(old.length, text.length);
  let head = 0;
  while (head < most && old[head] === text[head]) head++;
  let tail = 0;
  while (tail < most - head && old[old.length - 1 - tail] === text[text.length - 1 - tail]) tail++;
  return editText(node, head, old.length - tail, text.slice(head, text.length - tail));
}

/** Moves the paragraphs that the part touches further in or out. */
export function shiftLevels<T extends Rich>(node: T, by: 1 | -1, part: { start: number; end: number } | null = null): T {
  const count = breaksIn(node.text) + 1;
  const first = part ? breaksIn(node.text.slice(0, part.start)) : 0;
  const last = part ? breaksIn(node.text.slice(0, part.end)) : count - 1;
  const levels = trimmed(Array.from({ length: count }, (_, i) => {
    const level = node.levels[i] ?? 0;
    return i < first || i > last ? level : Math.min(MAX_LEVEL, Math.max(0, level + by));
  }));
  return { ...node, levels };
}

const limited = (value: number, least: number, most: number) => Math.min(most, Math.max(least, Math.round(value * 100) / 100));

/** Everything about the letters in another size. Bold and colors stay. */
export const scaleLetters = (style: TextStyle, by: number): TextStyle => ({
  ...style, fontSize: limited(style.fontSize * by, 1, 2000), letterSpacing: limited(style.letterSpacing * by, -200, 500),
  background: style.background && { ...style.background, padding: style.background.padding * by, radius: style.background.radius * by },
  outline: style.outline && { ...style.outline, width: style.outline.width * by },
});
