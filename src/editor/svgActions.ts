import { createPath } from "@/engine/factory";
import { createId } from "@/engine/id";
import { centerOf, rotatePoint } from "@/engine/geometry";
import { LIMITS, type PathNode } from "@/engine/model";
import { mapPath } from "@/engine/path";
import { placePicture } from "@/engine/picture";
import { readSvgShapes, type ReadColor } from "@/engine/svgShapes";
import { assetBytes } from "./assets";
import { currentDocument, documentStore } from "./documentStore";
import { notify, selectedNodes } from "./editorStore";
import { replaceNode } from "./pathTools";

/** Lets the browser read the color. */
function colorReader(): ReadColor {
  const context = document.createElement("canvas").getContext("2d");
  return (css) => {
    if (!context) return null;
    // Unknown colors leave the old value in place.
    const read = (before: string) => {
      context.fillStyle = before;
      context.fillStyle = css;
      return context.fillStyle;
    };
    const value = read("#000000");
    if (value !== read("#ffffff")) return null;
    if (value.startsWith("#")) return { color: value.toUpperCase(), opacity: 1 };
    const [r = 0, g = 0, b = 0, a = 1] = (value.match(/[\d.]+/g) ?? []).map(Number);
    return { color: `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`.toUpperCase(), opacity: a };
  };
}

/** Turns an SVG picture into a group of paths. */
export function breakUpSvg(): void {
  const [node] = selectedNodes();
  const info = node?.type === "image" ? currentDocument(documentStore.getState())?.assets[node.assetId] : undefined;
  const bytes = info && assetBytes(info.id);
  if (node?.type !== "image" || node.locked || !info || !bytes) return;
  try {
    const { width, height, shapes, lost } = readSvgShapes(new TextDecoder().decode(bytes), colorReader());
    const { source, target } = placePicture({ width, height }, node);
    const [sx, sy] = [target.width / source.width, target.height / source.height];
    const groups = shapes.length > 1 && node.groups.length < 8 ? [...node.groups, createId()] : node.groups;
    const nodes = shapes.slice(0, 1000).flatMap((s): PathNode[] => {
      const count = s.paths.reduce((sum, p) => sum + p.points.length, 0);
      if (count > LIMITS.pathPoints || s.paths.length > 2000) return [];
      const placed = mapPath(s.paths, (p) => ({ x: node.x + target.x + (p.x - source.x) * sx, y: node.y + target.y + (p.y - source.y) * sy }));
      const stroke = s.stroke && { ...s.stroke, width: Math.min(500, s.stroke.width * Math.sqrt(Math.abs(sx * sy))) };
      const path = createPath(s.name || node.name, placed, { fill: s.fill, stroke, fillRule: s.fillRule });
      const middle = rotatePoint(centerOf(path), node.rotation, centerOf(node));
      return [{ ...path, x: middle.x - path.width / 2, y: middle.y - path.height / 2, rotation: node.rotation, opacity: node.opacity, groups }];
    });
    if (nodes.length === 0) return notify("breakUp", "breakUpNothing");
    replaceNode(node.id, nodes);
    const missing = lost + shapes.length - nodes.length;
    if (missing > 0) notify("breakUp", "breakUpLost", { n: String(missing) });
  } catch (e) {
    console.warn(e);
    notify("breakUp", "breakUpNothing");
  }
}
