/** What a presentation is made of, so that new slides can look like the old ones. */
import type { PlanaDocument } from "./model";

export interface Used { value: string; count: number }
export interface Design { colors: Used[]; fonts: Used[]; fontSizes: { value: number; count: number }[] }

const COLOR = /^#[0-9a-f]{6}$/i;
const sorted = <T>(counts: ReadonlyMap<T, number>, limit: number) => [...counts].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([value, count]) => ({ value, count }));

/** Colors, fonts and sizes with the number of places where they are used, the most frequent first. */
export function designOf(doc: PlanaDocument, limit = 24): Design {
  const [colors, fonts, sizes] = [new Map<string, number>(), new Map<string, number>(), new Map<number, number>()];
  const count = <T>(counts: Map<T, number>, value: T) => counts.set(value, (counts.get(value) ?? 0) + 1);
  const walk = (value: unknown): void => {
    if (typeof value === "string") {
      if (COLOR.test(value)) count(colors, value.toUpperCase());
    } else if (Array.isArray(value)) value.forEach(walk);
    else if (typeof value === "object" && value !== null) {
      for (const [key, inner] of Object.entries(value)) {
        if (key === "fontFamily" && typeof inner === "string") count(fonts, inner);
        else if (key === "fontSize" && typeof inner === "number") count(sizes, Math.round(inner));
        else if (key !== "text" && key !== "name") walk(inner);
      }
    }
  };
  for (const { background, nodes } of Object.values(doc.slides)) {
    walk(background);
    walk(nodes);
  }
  return { colors: sorted(colors, limit), fonts: sorted(fonts, limit), fontSizes: sorted(sizes, limit) };
}
