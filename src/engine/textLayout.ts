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

/** The marker of each paragraph. Empty ones have none, and do not count. */
export function listMarkers(paragraphs: readonly string[], list: ListType): (string | null)[] {
  let count = 0;
  return paragraphs.map((p) => (list === "none" || p.trim() === "" ? null : list === "bullet" ? "•" : `${++count}.`));
}

export function breakLines(text: string, maxWidth: number, measure: Measure): string[] {
  const lines: string[] = [];
  const fits = (s: string) => measure(trimEnd(s)) <= maxWidth + 0.01;
  for (const paragraph of splitParagraphs(text)) {
    let line = "";
    for (const unit of breakUnits(paragraph)) {
      if (fits(line + unit)) {
        line += unit;
        continue;
      }
      if (line) lines.push(trimEnd(line));
      line = "";
      if (fits(unit)) {
        line = unit;
        continue;
      }
      // A single unit wider than the box: break anywhere.
      for (const g of graphemes(unit)) {
        if (line && !fits(line + g)) {
          lines.push(line);
          line = "";
        }
        line += g;
      }
    }
    lines.push(trimEnd(line));
  }
  return lines;
}
