import { clamp } from "./geometry";
import type { Easing } from "./model";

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
  if (target === 0 || target === 1 || (x1 === y1 && x2 === y2)) return target;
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

/** Damped oscillation, solved exactly, so that any moment can be shown without the ones before. */
function oscillation(bounce: number, x: number): number {
  const damping = 1 - 0.85 * bounce;
  // Chosen so that the swing has faded to 0.1 % at the end.
  const frequency = 6.9 / damping;
  if (damping > 0.999) return 1 - Math.exp(-frequency * x) * (1 + frequency * x);
  const damped = frequency * Math.sqrt(1 - damping * damping);
  return 1 - Math.exp(-damping * frequency * x) * (Math.cos(damped * x) + ((damping * frequency) / damped) * Math.sin(damped * x));
}

/** The rest that is left at the end is spread evenly, so that there is no jump. */
const spring = (bounce: number, x: number) => oscillation(bounce, x) + (1 - oscillation(bounce, 1)) * x;

/** A ball that falls to 1 and jumps back three times, each time lower. */
function bounce(x: number): number {
  const n = 7.5625;
  const d = 2.75;
  if (x < 1 / d) return n * x * x;
  if (x < 2 / d) return n * (x - 1.5 / d) ** 2 + 0.75;
  if (x < 2.5 / d) return n * (x - 2.25 / d) ** 2 + 0.9375;
  return n * (x - 2.625 / d) ** 2 + 0.984375;
}

export function ease(easing: Easing, x: number): number {
  const t = clamp(x, 0, 1);
  if (t === 0 || t === 1) return t;
  switch (easing.type) {
    case "bezier":
      return bezierEase(easing.points, t);
    case "spring":
      return spring(easing.bounce, t);
    case "bounce":
      return bounce(t);
    case "steps":
      return Math.floor(t * easing.count) / easing.count;
  }
}
