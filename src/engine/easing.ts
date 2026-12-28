import { clamp } from "./geometry";

/** Control points of a CSS-style cubic Bezier curve from (0,0) to (1,1). */
export type BezierPoints = readonly [x1: number, y1: number, x2: number, y2: number];

export const EASINGS = {
  linear: [0, 0, 1, 1],
  easeIn: [0.42, 0, 1, 1],
  easeOut: [0, 0, 0.58, 1],
  easeInOut: [0.42, 0, 0.58, 1],
  smooth: [0.65, 0, 0.35, 1],
} as const satisfies Record<string, BezierPoints>;

const curve = (a: number, b: number, t: number) => ((1 - 3 * b + 3 * a) * t + (3 * b - 6 * a)) * t * t + 3 * a * t;

/** Progress at time `x`, both in 0..1. The result may overshoot when y1 or y2 do. */
export function bezierEase([x1, y1, x2, y2]: BezierPoints, x: number): number {
  const target = clamp(x, 0, 1);
  if (target === 0 || target === 1) return target;
  // x(t) rises monotonically for x1, x2 in 0..1, so bisection always converges.
  let low = 0;
  let high = 1;
  let t = target;
  for (let i = 0; i < 40; i++) {
    const value = curve(x1, x2, t);
    if (Math.abs(value - target) < 1e-7) break;
    if (value < target) low = t;
    else high = t;
    t = (low + high) / 2;
  }
  return curve(y1, y2, t);
}
