/** Transitions as pure functions of time, shared by the presentation and later the export. */
import { bezierEase } from "./easing";
import { toRadians, type Point, type Rect } from "./geometry";
import type { Transition } from "./model";

/** One slide on screen. Offsets and clips are fractions of the slide size. */
export interface Layer {
  slide: "from" | "to";
  x: number;
  y: number;
  scale: number;
  alpha: number;
  clip: Rect | null;
}

/** View on the flow canvas: centre, visible width and rotation in degrees. */
export interface Camera { x: number; y: number; width: number; rotation: number }

export type TransitionFrame = { kind: "layers"; layers: Layer[] } | { kind: "camera"; camera: Camera }
  /** The objects themselves move from one slide to the other. */
  | { kind: "morph"; time: number };

const VECTORS: Record<Transition["direction"], Point> = { left: { x: 1, y: 0 }, right: { x: -1, y: 0 }, up: { x: 0, y: 1 }, down: { x: 0, y: -1 } };

/**
 * Smooth zooming and panning after van Wijk and Nuij (2003). `lift` scales how far
 * the camera pulls back on the way: 0 moves straight, 1 is the natural path.
 */
export function flyCamera(from: Camera, to: Camera, lift: number, t: number): Camera {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const distance = Math.hypot(dx, dy);
  const rotation = from.rotation + (to.rotation - from.rotation) * t;
  const ratio = to.width / from.width;
  if (lift < 0.05 || distance < 1e-6)
    return { x: from.x + dx * t, y: from.y + dy * t, width: from.width * ratio ** t, rotation };

  const rho = Math.SQRT2 * lift;
  const rho2 = rho * rho;
  const w0 = from.width;
  const w1 = to.width;
  const b0 = (w1 * w1 - w0 * w0 + rho2 * rho2 * distance * distance) / (2 * w0 * rho2 * distance);
  const b1 = (w1 * w1 - w0 * w0 - rho2 * rho2 * distance * distance) / (2 * w1 * rho2 * distance);
  const r0 = -Math.asinh(b0);
  const r1 = -Math.asinh(b1);
  const s = (t * (r1 - r0)) / rho;
  const u = (w0 / (rho2 * distance)) * (Math.cosh(r0) * Math.tanh(rho * s + r0) - Math.sinh(r0));
  return { x: from.x + u * dx, y: from.y + u * dy, width: (w0 * Math.cosh(r0)) / Math.cosh(rho * s + r0), rotation };
}

const layer = (slide: Layer["slide"], change: Partial<Layer> = {}): Layer => ({ slide, x: 0, y: 0, scale: 1, alpha: 1, clip: null, ...change });

/**
 * State at `time` in 0..1. `from` and `to` are the slides on the flow canvas. With `seeThrough`
 * the slides have no background, so the old one has to go instead of being covered.
 */
export function evaluateTransition(transition: Transition, from: Rect, to: Rect, time: number, seeThrough = false): TransitionFrame {
  const t = bezierEase(transition.easing, time);
  const v = VECTORS[transition.direction];
  const layers = (...list: Layer[]): TransitionFrame => ({ kind: "layers", layers: list });
  const appear = (old: Layer, next: Layer, part: number): TransitionFrame => {
    const alpha = Math.min(1, Math.max(0, part));
    return layers(seeThrough ? { ...old, alpha: 1 - alpha } : old, { ...next, alpha });
  };
  switch (transition.type) {
    case "none":
      return layers(layer("to"));
    case "fade":
      return appear(layer("from"), layer("to"), t);
    case "push":
      return layers(layer("from", { x: -v.x * t, y: -v.y * t }), layer("to", { x: v.x * (1 - t), y: v.y * (1 - t) }));
    case "wipe": {
      const p = Math.min(1, Math.max(0, t));
      const clip = {
        x: v.x > 0 ? 1 - p : 0,
        y: v.y > 0 ? 1 - p : 0,
        width: v.x !== 0 ? p : 1,
        height: v.y !== 0 ? p : 1,
      };
      const rest = {
        x: v.x < 0 ? p : 0,
        y: v.y < 0 ? p : 0,
        width: v.x !== 0 ? 1 - p : 1,
        height: v.y !== 0 ? 1 - p : 1,
      };
      return layers(layer("from", { clip: seeThrough ? rest : null }), layer("to", { clip }));
    }
    case "zoom":
      return appear(layer("from", { scale: 1 + t * 0.35 }), layer("to", { scale: 0.7 + 0.3 * t }), t * 1.4);
    case "morph":
      return { kind: "morph", time: t };
    case "camera": {
      const view = (r: Rect): Camera => ({ x: r.x + r.width / 2, y: r.y + r.height / 2, width: r.width, rotation: 0 });
      const camera = flyCamera(view(from), view(to), transition.lift, t);
      // The tilt rises and falls, so that both ends are level.
      return { kind: "camera", camera: { ...camera, rotation: transition.tilt * Math.sin(Math.PI * Math.min(1, Math.max(0, t))) } };
    }
  }
}

/** Area of the flow canvas that a camera shows, for culling. */
export function cameraBounds(c: Camera, aspect: number): Rect {
  const h = c.width / aspect;
  const cos = Math.abs(Math.cos(toRadians(c.rotation)));
  const sin = Math.abs(Math.sin(toRadians(c.rotation)));
  const width = c.width * cos + h * sin;
  const height = c.width * sin + h * cos;
  return { x: c.x - width / 2, y: c.y - height / 2, width, height };
}
