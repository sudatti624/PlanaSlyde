/** Finds things on a slide that a viewer would notice. Used to review generated slides. */
import { contrastRatio } from "./color";
import { boundsOf, type Rect } from "./geometry";
import { composeSlide } from "./masters";
import type { Paint, PlanaDocument, SceneNode, TextNode } from "./model";
import { cellFill, cellOf, cellStyle, visibleCells } from "./table";

export type SlideIssue =
  | { kind: "outside"; objectId: string; detail: string }
  | { kind: "overlap"; objectId: string; otherId: string; detail: string }
  | { kind: "contrast"; objectId: string; detail: string }
  | { kind: "smallText"; objectId: string; detail: string }
  | { kind: "emptyText"; objectId: string; detail: string };

const colors = (p: Paint) => (p.type === "solid" ? [p.color] : p.stops.map((s) => s.color));
const contains = (a: Rect, b: Rect) => a.x <= b.x && a.y <= b.y && a.x + a.width >= b.x + b.width && a.y + a.height >= b.y + b.height;

function overlap(a: Rect, b: Rect): number {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return width > 0 && height > 0 ? width * height : 0;
}

/** What lies directly behind a text, or null when that cannot be told, e.g. over a picture. */
function backdrop(nodes: readonly SceneNode[], text: TextNode, background: Paint): Paint | null {
  const area = boundsOf(text);
  const own = text.style.background;
  if (own && own.opacity * text.opacity > 0.95) return { type: "solid", color: own.color, opacity: 1 };
  for (const n of nodes.slice(0, nodes.indexOf(text)).reverse()) {
    if (!n.visible || overlap(boundsOf(n), area) === 0) continue;
    if (n.type === "text") continue;
    const solid = n.type === "shape" && n.shape === "rectangle" && n.fill && n.fill.opacity * n.opacity > 0.95 && contains(boundsOf(n), area);
    return solid && n.type === "shape" ? n.fill : null;
  }
  return background;
}

export function checkSlide(doc: PlanaDocument, slideId: string): SlideIssue[] {
  const source = doc.slides[slideId];
  if (!source) return [];
  const slide = composeSlide(doc, source);
  const issues: SlideIssue[] = [];
  const frame = { x: 0, y: 0, ...doc.slideSize };
  const nodes = slide.nodes.filter((n) => n.visible);
  const texts = nodes.filter((n): n is TextNode => n.type === "text");
  for (const n of texts) {
    const b = boundsOf(n);
    if (!n.text.trim()) {
      issues.push({ kind: "emptyText", objectId: n.id, detail: "The text is empty." });
      continue;
    }
    if (!contains(frame, b))
      issues.push({ kind: "outside", objectId: n.id, detail: `The text reaches from (${Math.round(b.x)}, ${Math.round(b.y)}) to (${Math.round(b.x + b.width)}, ${Math.round(b.y + b.height)}), beyond the slide of ${frame.width} × ${frame.height}.` });
    // 1.6 % of the height is about 17 px on a slide of 1080 px.
    if (n.style.fontSize < doc.slideSize.height * 0.016) issues.push({ kind: "smallText", objectId: n.id, detail: `${n.style.fontSize} px is hard to read from a distance.` });
    const behind = backdrop(slide.nodes, n, slide.background);
    if (behind) {
      const ratio = Math.min(...colors(behind).map((c) => contrastRatio(n.style.color, c)));
      const large = n.style.fontSize >= doc.slideSize.height * 0.04;
      const needed = large ? 3 : 4.5;
      if (ratio < needed) issues.push({ kind: "contrast", objectId: n.id, detail: `The contrast is ${ratio.toFixed(1)}:1. At least ${needed}:1 is needed at this size.` });
    }
  }
  texts.forEach((a, i) => {
    for (const b of texts.slice(i + 1)) {
      const [ra, rb] = [boundsOf(a), boundsOf(b)];
      if (overlap(ra, rb) > Math.min(ra.width * ra.height, rb.width * rb.height) * 0.05)
        issues.push({ kind: "overlap", objectId: a.id, otherId: b.id, detail: "Two texts overlap." });
    }
  });
  for (const n of nodes) {
    if (n.type !== "table") continue;
    const b = boundsOf(n);
    if (!contains(frame, b))
      issues.push({ kind: "outside", objectId: n.id, detail: `The table reaches to (${Math.round(b.x + b.width)}, ${Math.round(b.y + b.height)}), beyond the slide of ${frame.width} × ${frame.height}.` });
    // One of each kind is enough to find the cause.
    const cells = visibleCells(n).filter((a) => cellOf(n, a).text.trim() !== "");
    const at = (a: { row: number; column: number }) => `Row ${a.row}, column ${a.column}: `;
    const small = cells.find((a) => cellStyle(n, a).fontSize < doc.slideSize.height * 0.016);
    if (small) issues.push({ kind: "smallText", objectId: n.id, detail: `${at(small)}${cellStyle(n, small).fontSize} px is hard to read from a distance.` });
    const ratioOf = (a: { row: number; column: number }) => {
      const fill = cellFill(n, a);
      return fill === null ? null : contrastRatio(cellStyle(n, a).color, fill);
    };
    const weak = cells.find((a) => (ratioOf(a) ?? 21) < (cellStyle(n, a).fontSize >= doc.slideSize.height * 0.04 ? 3 : 4.5));
    if (weak) issues.push({ kind: "contrast", objectId: n.id, detail: `${at(weak)}the contrast is only ${(ratioOf(weak) ?? 0).toFixed(1)}:1.` });
  }
  for (const n of nodes)
    if (n.type === "chart" && n.style.fontSize < doc.slideSize.height * 0.016) issues.push({ kind: "smallText", objectId: n.id, detail: `${n.style.fontSize} px is hard to read from a distance.` });
  for (const n of nodes) {
    if (n.type === "chart" && !contains(frame, boundsOf(n)) && overlap(frame, boundsOf(n)) > 0) issues.push({ kind: "outside", objectId: n.id, detail: "A part of the chart lies beyond the slide." });
    if (n.type !== "text" && n.type !== "table" && overlap(frame, boundsOf(n)) === 0 && !(n.type === "shape" && n.shape === "line"))
      issues.push({ kind: "outside", objectId: n.id, detail: "The object is completely outside of the slide." });
  }
  return issues;
}
