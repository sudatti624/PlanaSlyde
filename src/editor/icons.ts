/** Icons of Lucide. They become paths, so every color and point can be changed. */
import { createPath } from "@/engine/factory";
import type { Point } from "@/engine/geometry";
import type { PathNode } from "@/engine/model";
import { intoFrame } from "@/engine/path";
import { outline } from "@/engine/svgShapes";
import { addNodes } from "./actions";
import { currentDocument, documentStore } from "./documentStore";
import { editorStore } from "./editorStore";
import { COMMON_ICONS, ICON_WORDS } from "./iconWords";

export type IconElement = [tag: string, attrs: Record<string, string>];
export interface Icon { name: string; aliases: readonly string[]; words: string; elements: IconElement[] }

const GRID = { x: 0, y: 0, width: 24, height: 24 };
/** Lines of two units on the grid, as percentages of the size. */
const LINE_WIDTH = 100 / 12;

let icons: Promise<ReadonlyMap<string, Icon>> | null = null;
/** Half a megabyte that few presentations need, so it is loaded on request. */
export const loadIcons = () => (icons ??= import("./icons.json?raw").then(({ default: text }) => {
  const data = JSON.parse(text) as Record<string, { a?: string; n: IconElement[] }>;
  return new Map(Object.entries(data).map(([name, { a, n }]) => [name, { name, aliases: a?.split(" ") ?? [], words: ` ${name} ${a ?? ""}`.replaceAll("-", " "), elements: n }]));
}));

/** Every word has to match. Whole words come first, then the shortest names. */
export function findIcons(all: ReadonlyMap<string, Icon>, query: string): Icon[] {
  const words = query.trim().toLowerCase().split(/[\s、,]+/).filter(Boolean);
  if (words.length === 0) {
    const common = COMMON_ICONS.flatMap((n) => all.get(n) ?? []);
    const shown = new Set(common);
    return [...common, ...[...all.values()].filter((i) => !shown.has(i))];
  }
  const choices = words.map((word) => {
    const known = Object.entries(ICON_WORDS).filter(([w]) => w === word || (w.length > 1 && word.length > 1 && (w.startsWith(word) || word.startsWith(w))));
    return known.length > 0 ? known.flatMap(([, names]) => names.split(" ")) : [word.replaceAll("-", " ")];
  });
  const score = (icon: Icon) => {
    let sum = icon.name.length;
    for (const names of choices) {
      const found = names.map((n, i) => {
        const at = icon.words.indexOf(` ${n.replaceAll("-", " ")}`);
        if (at < 0) return Infinity;
        const whole = /^( |$)/.test(icon.words.slice(at + 1 + n.length));
        return (whole ? 0 : 200) + (at === 0 ? 0 : 50) + i * 20;
      });
      sum += Math.min(...found);
    }
    return sum;
  };
  return [...all.values()].map((icon) => ({ icon, rank: score(icon) })).filter((e) => e.rank < Infinity).sort((a, b) => a.rank - b.rank).map((e) => e.icon);
}

/** Also by one of the former names, which others may still know. */
export const iconNamed = (all: ReadonlyMap<string, Icon>, name: string): Icon | undefined =>
  all.get(name) ?? [...all.values()].find((i) => i.aliases.includes(name));

export function createIcon(icon: Icon, center: Point, size: number, color: string): PathNode {
  const paths = icon.elements.flatMap(([name, attrs]) => outline({ name, attrs }) ?? []);
  return {
    ...createPath(icon.name, paths, { stroke: { color, opacity: 1, width: LINE_WIDTH }, scaleStroke: true }),
    x: center.x - size / 2, y: center.y - size / 2, width: size, height: size, paths: intoFrame(paths, GRID),
  };
}

export function insertIcon(icon: Icon): void {
  const size = currentDocument(documentStore.getState())?.slideSize;
  if (!size) return;
  editorStore.setState({ iconsOpen: false, tool: "select" });
  addNodes([createIcon(icon, { x: size.width / 2, y: size.height / 2 }, Math.round(Math.min(size.width, size.height) * 0.2), "#8068F5")], "hAdd");
}
