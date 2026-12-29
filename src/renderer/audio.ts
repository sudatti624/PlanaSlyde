/** The button that stands for an audio object, and the mark on videos while editing. */
import { Graphics } from "pixi.js";
import { contrastRatio } from "@/engine/color";
import type { AudioNode } from "@/engine/model";

const DARK = "#202020";

export function drawAudio(node: AudioNode): Graphics {
  const { width: w, height: h, color } = node;
  const size = Math.min(w, h);
  const ink = contrastRatio("#FFFFFF", color) >= 3 ? "#FFFFFF" : DARK;
  const g = new Graphics().roundRect(0, 0, w, h, size * 0.28).fill(color);
  // On a grid of 24, in the middle of the button.
  const s = (size * 0.56) / 24;
  const p = (x: number, y: number): [number, number] => [w / 2 + (x - 12) * s, h / 2 + (y - 12) * s];
  g.poly([...p(3, 9), ...p(7, 9), ...p(12, 4.5), ...p(12, 19.5), ...p(7, 15), ...p(3, 15)]).fill(ink);
  const [cx, cy] = p(11.5, 12);
  for (const radius of [4.5, 8.5])
    g.moveTo(cx + Math.cos(-0.8) * radius * s, cy + Math.sin(-0.8) * radius * s).arc(cx, cy, radius * s, -0.8, 0.8).stroke({ color: ink, width: 2 * s, cap: "round" });
  return g;
}

/** Tells a video from a picture. */
export function drawPlayMark(w: number, h: number): Graphics {
  const r = Math.min(80, Math.min(w, h) * 0.16);
  const g = new Graphics().circle(w / 2, h / 2, r).fill({ color: DARK, alpha: 0.6 });
  return g.poly([w / 2 - r * 0.32, h / 2 - r * 0.46, w / 2 + r * 0.5, h / 2, w / 2 - r * 0.32, h / 2 + r * 0.46]).fill("#FFFFFF");
}
