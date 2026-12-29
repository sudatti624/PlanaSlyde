/**
 * Line breaking with Japanese kinsoku rules. Pure: the caller supplies the text
 * measurement, so editing, presenting and exporting produce the same lines.
 */
import type { ListType } from "./model";

export type Measure = (text: string) => number;

/** Characters that must not start a line (JIS X 4051, common subset). */
const NO_START = new Set("、。，．・：；？！゛゜ヽヾゝゞ々ー）］｝〕〉》」』】〙〗〟’”»ぁぃぅぇぉっゃゅょゎゕゖァィゥェォッャュョヮヵヶ‐゠–〜～?!:;,.)]}%％℃…‥｡､｣･ｰｧｨｩｪｫｯｬｭｮﾞﾟ");
/** Characters that must not end a line. */
const NO_END = new Set("（［｛〔〈《「『【〘〖〝‘“«([{￥＄¥$｢");
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303f\uff00-\uffef]|\p{Extended_Pictographic}/u;

const segmenter = new Intl.Segmenter("ja", { granularity: "grapheme" });
const graphemes = (text: string) => Array.from(segmenter.segment(text), (s) => s.segment);
const isSpace = (s: string) => s === " " || s === "\t" || s === "\u3000";

function canBreak(before: string, after: string): boolean {
  if (isSpace(after)) return false;
  if (isSpace(before)) return true;
  if (NO_START.has(after) || NO_END.has(before)) return false;
  // Inseparable pairs such as —— and ……
  if (before === after && (before === "—" || before === "―")) return false;
  return CJK.test(before) || CJK.test(after) || before === "-" || before === "—";
}

/** Splits a paragraph into chunks that must stay on one line whenever they fit. */
export function breakUnits(paragraph: string): string[] {
  const units: string[] = [];
  let current = "";
  let previous = "";
  for (const g of graphemes(paragraph)) {
    if (current && canBreak(previous, g)) {
      units.push(current);
      current = "";
    }
    current += g;
    previous = g;
  }
  if (current) units.push(current);
  return units;
}

const trimEnd = (s: string) => s.replace(/[ \t\u3000]+$/, "");

export const splitParagraphs = (text: string) => text.replace(/\r\n?/g, "\n").split("\n");

const alphabetic = (n: number): string => (n > 26 ? alphabetic(Math.floor((n - 1) / 26)) : "") + String.fromCharCode(97 + ((n - 1) % 26));
const ROMAN = [[1000, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"], [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]] as const;
function roman(n: number): string {
  let out = "";
  for (const [value, letters] of ROMAN) for (; n >= value; n -= value) out += letters;
  return out;
}
const NUMBERS = [String, alphabetic, roman] as const;
const BULLETS = ["•", "–"] as const;
/** Every character that a marker can consist of. */
export const MARKER_LETTERS = "•–0123456789.abcdefghijklmnopqrstuvwxyz";

/** The marker of each paragraph. Empty ones have none, and do not count. Every level counts on its own. */
export function listMarkers(paragraphs: readonly string[], list: ListType, levels: readonly number[] = []): (string | null)[] {
  const counts: number[] = [];
  return paragraphs.map((p, i) => {
    if (list === "none" || p.trim() === "") return null;
    const level = levels[i] ?? 0;
    if (list === "bullet") return BULLETS[level % BULLETS.length] ?? null;
    counts.length = Math.min(counts.length, level + 1);
    counts[level] = (counts[level] ?? 0) + 1;
    return `${(NUMBERS[level % NUMBERS.length] ?? String)(counts[level] ?? 1)}.`;
  });
}

export interface LinePart { start: number; end: number }

/** The lines of one paragraph, as places in it. `measure` gets places as well, because letters can differ. */
export function breakParagraph(paragraph: string, maxWidth: number, measure: (start: number, end: number) => number): LinePart[] {
  const lines: LinePart[] = [];
  /** Spaces at the end of a line hang over its edge. */
  const trimmed = (start: number, end: number) => start + trimEnd(paragraph.slice(start, end)).length;
  const fits = (start: number, end: number) => measure(start, trimmed(start, end)) <= maxWidth + 0.01;
  let start = 0;
  let end = 0;
  for (const unit of breakUnits(paragraph)) {
    const next = end + unit.length;
    if (fits(start, next)) {
      end = next;
      continue;
    }
    if (end > start) lines.push({ start, end: trimmed(start, end) });
    start = end;
    if (fits(start, next)) {
      end = next;
      continue;
    }
    // A single unit wider than the box: break anywhere.
    for (const g of graphemes(unit)) {
      if (end > start && !fits(start, end + g.length)) {
        lines.push({ start, end });
        start = end;
      }
      end += g.length;
    }
  }
  lines.push({ start, end: trimmed(start, end) });
  return lines;
}

export const breakLines = (text: string, maxWidth: number, measure: Measure): string[] =>
  splitParagraphs(text).flatMap((p) => breakParagraph(p, maxWidth, (start, end) => measure(p.slice(start, end))).map(({ start, end }) => p.slice(start, end)));
