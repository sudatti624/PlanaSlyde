import { clamp } from "./geometry";
import type { SlidePattern } from "./model";

/** Diameter of the dots, or width of the lines, in slide pixels. */
export const patternThickness = ({ type, spacing }: Pick<SlidePattern, "type" | "spacing">): number =>
  (type === "dots" ? clamp(spacing * 0.06, 1, 8) * 2 : clamp(spacing * 0.04, 1, 4));

/** Where the dots or lines of a pattern are. The margins on opposite sides are the same. */
export function patternLayout(pattern: SlidePattern, width: number, height: number): { columns: number[]; rows: number[]; thickness: number } {
  const { spacing } = pattern;
  const thickness = patternThickness(pattern);
  const along = (length: number) => {
    const first = ((length % spacing) / 2 + spacing / 2) % spacing;
    const places: number[] = [];
    for (let at = first - spacing; at < length + thickness; at += spacing) if (at > -thickness) places.push(at);
    return places;
  };
  return { columns: along(width), rows: along(height), thickness };
}
