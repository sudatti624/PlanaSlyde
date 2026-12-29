/** What an object covers. Its shadow has this shape, on screen and in PDF files. */
import { toRadians } from "@/engine/geometry";
import type { ImageNode, SceneNode, Shadow, VideoNode } from "@/engine/model";
import { strokeWidthOf } from "@/engine/path";
import { paintChart } from "./chart";
import { paintPath, shapePath } from "./paint";
import { CanvasPath } from "./shadow";
import { borderAreas, cellAreas, paintCells, paintLetters, textBackdrop } from "./text";

/** How far the object itself is drawn over its frame. */
export function bleed(node: SceneNode): number {
  if (node.type === "image" || node.type === "video" || node.type === "audio") return 0;
  if (node.type === "shape") return node.stroke?.width ?? 0;
  if (node.type === "path") return strokeWidthOf(node) * 1.5 + 1;
  if (node.type === "table") return (node.border?.width ?? 0) / 2;
  if (node.type === "chart") return node.style.fontSize * 0.5;
  const { fontSize, background, outline } = node.style;
  return Math.max(fontSize * 0.25, background?.padding ?? 0, outline?.width ?? 0);
}

/** The offset in the coordinates of the object, so that the light comes from the same side for all. */
export function shadowOffset(node: SceneNode, { x, y }: Shadow): { x: number; y: number } {
  const angle = -toRadians(node.rotation);
  return { x: x * Math.cos(angle) - y * Math.sin(angle), y: x * Math.sin(angle) + y * Math.cos(angle) };
}

/** Pictures are missing here, because their shape depends on their pixels. */
export function paintSilhouette(ctx: CanvasRenderingContext2D, node: Exclude<SceneNode, ImageNode | VideoNode>): void {
  const { width: w, height: h } = node;
  switch (node.type) {
    case "shape": {
      const path = () => {
        ctx.beginPath();
        shapePath(new CanvasPath(ctx), node.shape, w, h, node.cornerRadii);
      };
      if (node.fill && node.shape !== "line") {
        path();
        ctx.globalAlpha = node.fill.opacity;
        ctx.fill();
      }
      if (node.stroke && node.stroke.width > 0) {
        path();
        ctx.globalAlpha = node.stroke.opacity;
        ctx.lineWidth = node.stroke.width;
        ctx.lineJoin = node.shape === "rectangle" ? "miter" : "round";
        ctx.lineCap = "round";
        ctx.stroke();
      }
      return;
    }
    case "text": {
      const { background, outline } = node.style;
      // A box behind the text casts the shadow. Without one, the letters do.
      if (!background) return paintLetters(ctx, node, outline ? outline.width * 2 : 0);
      ctx.globalAlpha = background.opacity;
      ctx.beginPath();
      for (const { x, y, width, height } of textBackdrop(node)) ctx.roundRect(x, y, width, height, background.radius);
      return ctx.fill();
    }
    case "path":
      return paintPath(ctx, node, false);
    case "chart":
      return paintChart(ctx, node, false);
    case "table":
      for (const { x, y, width, height } of [...cellAreas(node), ...borderAreas(node)]) ctx.fillRect(x, y, width, height);
      return paintCells(ctx, node, false);
    case "audio":
      ctx.beginPath();
      ctx.roundRect(0, 0, w, h, Math.min(w, h) * 0.28);
      ctx.fill();
  }
}
