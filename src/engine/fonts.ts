import type { PlanaDocument } from "./model";
import { textsOf } from "./table";

/** The font that comes with the app and looks the same everywhere. */
export const APP_FONT = "sans";

/** Installed fonts that the document uses, most frequent first. */
export function usedFonts(doc: PlanaDocument): string[] {
  const count = new Map<string, number>();
  for (const slide of Object.values(doc.slides))
    for (const n of textsOf(slide.nodes)) if (n.style.fontFamily !== APP_FONT) count.set(n.style.fontFamily, (count.get(n.style.fontFamily) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1]).map(([name]) => name);
}

/** Those of them that this computer lacks. Font names ignore upper and lower case. */
export function missingFonts(doc: PlanaDocument, installed: readonly string[]): string[] {
  const known = new Set(installed.map((n) => n.toLowerCase()));
  return usedFonts(doc).filter((n) => !known.has(n.toLowerCase()));
}

/** `index`: which font of the file it is. `bold` and `slanted`: the font has no such letters, and the system makes them up. */
export interface FontFile { data: Uint8Array; index: number; bold: boolean; slanted: boolean }
