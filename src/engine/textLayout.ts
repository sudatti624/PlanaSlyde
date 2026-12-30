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

/** So many pieces are tried one by one. Usual lines are shorter. */
const ONE_BY_ONE = 64;

/** The first of the pieces from `first` on that does not fit any more. Long lines are not measured again for every piece. */
function firstOver(ends: readonly number[], first: number, fits: (end: number) => boolean): number {
  const fitsAt = (i: number) => fits(ends[i] ?? 0);
  const near = Math.min(ends.length, first + ONE_BY_ONE);
  for (let i = first; i < near; i++) if (!fitsAt(i)) return i;
  let low = near;
  let high = near;
  for (let step = ONE_BY_ONE; high < ends.length && fitsAt(high); step *= 2) {
    low = high + 1;
    high = Math.min(ends.length, high + step);
  }
  while (low < high) {
    const middle = (low + high) >> 1;
    if (fitsAt(middle)) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** Where each of the pieces ends, when the first one begins at `at`. */
const endsOf = (pieces: readonly string[], at: number) => pieces.map((p) => (at += p.length));

/** The lines of one paragraph, as places in it. `measure` gets places as well, because letters can differ. */
export function breakParagraph(paragraph: string, maxWidth: number, measure: (start: number, end: number) => number): LinePart[] {
  const lines: LinePart[] = [];
  /** Spaces at the end of a line hang over its edge. */
  const trimmed = (start: number, end: number) => {
    while (end > start && isSpace(paragraph.charAt(end - 1))) end--;
    return end;
  };
  let start = 0;
  let end = 0;
  const fits = (to: number) => measure(start, trimmed(start, to)) <= maxWidth + 0.01;
  const units = endsOf(breakUnits(paragraph), 0);
  for (let i = 0; i < units.length; ) {
    const over = firstOver(units, i, fits);
    if (over > i) {
      end = units[over - 1] ?? end;
      i = over;
    } else if (end > start) {
      lines.push({ start, end: trimmed(start, end) });
      start = end;
    } else {
      // A single unit wider than the box: break anywhere.
      const letters = endsOf(graphemes(paragraph.slice(start, units[i])), start);
      for (let k = 0; k < letters.length; ) {
        const next = Math.max(firstOver(letters, k, fits), end > start ? k : k + 1);
        if (next === k) {
          lines.push({ start, end });
          start = end;
        } else {
          end = letters[next - 1] ?? end;
          k = next;
        }
      }
      i++;
    }
  }
  lines.push({ start, end: trimmed(start, end) });
  return lines;
}

export const breakLines = (text: string, maxWidth: number, measure: Measure): string[] =>
  splitParagraphs(text).flatMap((p) => breakParagraph(p, maxWidth, (start, end) => measure(p.slice(start, end))).map(({ start, end }) => p.slice(start, end)));
