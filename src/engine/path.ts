/** Free outlines. The points of an object are stored as parts of its frame, from 0 to 1, so resizing never touches them. */
import { centerOf, rotatePoint, type Point, type Rect } from "./geometry";
import type { PathNode, ShapeNode, SubPath } from "./model";

export type PathPoint = SubPath["points"][number];
type Cubic = readonly [Point, Point, Point, Point];

const corner = (p: Point): PathPoint => ({ x: p.x, y: p.y, in: null, out: null });
const mix = (a: Point, b: Point, t: number): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const plain = (p: Point): Point => ({ x: p.x, y: p.y });
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

export const mapPath = (paths: readonly SubPath[], change: (p: Point) => Point): SubPath[] =>
  paths.map((s) => ({ ...s, points: s.points.map((p) => ({ ...change(p), in: p.in && change(p.in), out: p.out && change(p.out) })) }));

/** The pieces between neighbouring points. The last one of a closed path leads back to its start. */
export function segmentsOf(s: SubPath): { from: PathPoint; to: PathPoint }[] {
  const { points } = s;
  return points.flatMap((from, i) => {
    const to = points[i + 1] ?? (s.closed && points.length > 1 ? points[0] : undefined);
    return to ? [{ from, to }] : [];
  });
}
const cubicOf = ({ from, to }: { from: PathPoint; to: PathPoint }): Cubic => [plain(from), plain(from.out ?? from), plain(to.in ?? to), plain(to)];

export function pointOn([a, b, c, d]: Cubic, t: number): Point {
  const u = 1 - t;
  const [ka, kb, kc, kd] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
  return { x: ka * a.x + kb * b.x + kc * c.x + kd * d.x, y: ka * a.y + kb * b.y + kc * c.y + kd * d.y };
}

/** Where a curve turns around on one axis. */
function turns(a: number, b: number, c: number, d: number): number[] {
  const [k2, k1, k0] = [-a + 3 * b - 3 * c + d, 2 * (a - 2 * b + c), b - a];
  if (Math.abs(k2) < 1e-12) return Math.abs(k1) < 1e-12 ? [] : [-k0 / k1];
  const root = k1 * k1 - 4 * k2 * k0;
  return root < 0 ? [] : [(-k1 + Math.sqrt(root)) / (2 * k2), (-k1 - Math.sqrt(root)) / (2 * k2)];
}

/** The box around the drawn line. Control points do not count. */
export function pathBounds(paths: readonly SubPath[]): Rect | null {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  const add = (p: Point) => {
    left = Math.min(left, p.x);
    top = Math.min(top, p.y);
    right = Math.max(right, p.x);
    bottom = Math.max(bottom, p.y);
  };
  for (const s of paths) {
    s.points.forEach(add);
    for (const segment of segmentsOf(s)) {
      if (!segment.from.out && !segment.to.in) continue;
      const c = cubicOf(segment);
      for (const t of [...turns(c[0].x, c[1].x, c[2].x, c[3].x), ...turns(c[0].y, c[1].y, c[2].y, c[3].y)]) if (t > 0 && t < 1) add(pointOn(c, t));
    }
  }
  return left > right ? null : { x: left, y: top, width: right - left, height: bottom - top };
}

/** Turns coordinates into parts of a box. */
export const intoFrame = (paths: readonly SubPath[], box: Rect): SubPath[] =>
  mapPath(paths, (p) => ({ x: box.width > 0 ? (p.x - box.x) / box.width : 0, y: box.height > 0 ? (p.y - box.y) / box.height : 0 }));

/** The points in pixels, from the top left corner of the frame. */
export const localPath = (n: Pick<PathNode, "paths" | "width" | "height">): SubPath[] => mapPath(n.paths, (p) => ({ x: p.x * n.width, y: p.y * n.height }));

/** Takes over changed points, given as by `localPath`. Everything that was not changed stays where it is, also when turned. */
export function reshape(n: PathNode, local: readonly SubPath[]): PathNode {
  const box = pathBounds(local);
  if (!box) return n;
  const area = { ...box, x: n.x + box.x, y: n.y + box.y };
  const middle = rotatePoint(centerOf(area), n.rotation, centerOf(n));
  // Relative to the new frame, the line would change its width with every point.
  const line = n.scaleStroke && n.stroke ? { stroke: { ...n.stroke, width: strokeWidthOf(n) }, scaleStroke: false } : {};
  return { ...n, ...line, x: middle.x - box.width / 2, y: middle.y - box.height / 2, width: box.width, height: box.height, paths: intoFrame(local, box) };
}

/** The points on the slide. */
export const worldPath = (n: PathNode): SubPath[] =>
  mapPath(localPath(n), (p) => rotatePoint({ x: p.x + n.x, y: p.y + n.y }, n.rotation, centerOf(n)));

export const strokeWidthOf = (n: Pick<PathNode, "stroke" | "scaleStroke" | "width" | "height">): number =>
  n.stroke ? (n.scaleStroke ? (n.stroke.width * Math.min(n.width, n.height)) / 100 : n.stroke.width) : 0;

// Editing

export interface PathAddress { path: number; point: number }

const changeSub = (paths: readonly SubPath[], index: number, change: (s: SubPath) => SubPath): SubPath[] => paths.map((s, i) => (i === index ? change(s) : s));

export const movePoint = (paths: readonly SubPath[], at: PathAddress, dx: number, dy: number): SubPath[] => {
  const by = (p: Point): Point => ({ x: p.x + dx, y: p.y + dy });
  return changeSub(paths, at.path, (s) => ({ ...s, points: s.points.map((p, i) => (i === at.point ? { ...by(p), in: p.in && by(p.in), out: p.out && by(p.out) } : p)) }));
};

/** The handle on the other side turns along, unless `alone`. */
export const moveHandle = (paths: readonly SubPath[], at: PathAddress, side: "in" | "out", to: Point, alone: boolean): SubPath[] =>
  changeSub(paths, at.path, (s) => ({
    ...s,
    points: s.points.map((p, i) => {
      if (i !== at.point) return p;
      const other = side === "in" ? "out" : "in";
      const opposite = p[other];
      const next = { ...p, [side]: plain(to) };
      const length = distance(p, to);
      if (alone || !opposite || length < 1e-9) return next;
      const k = distance(p, opposite) / length;
      return { ...next, [other]: { x: p.x - (to.x - p.x) * k, y: p.y - (to.y - p.y) * k } };
    }),
  }));

/** A corner gets handles along the direction of its neighbours, a smooth point loses them. */
export const toggleSmooth = (paths: readonly SubPath[], at: PathAddress): SubPath[] =>
  changeSub(paths, at.path, (s) => {
    const count = s.points.length;
    return {
      ...s,
      points: s.points.map((p, i) => {
        if (i !== at.point) return p;
        if (p.in || p.out) return corner(p);
        const before = s.points[i - 1] ?? (s.closed ? s.points[count - 1] : undefined) ?? p;
        const after = s.points[i + 1] ?? (s.closed ? s.points[0] : undefined) ?? p;
        const length = distance(before, after) || 1;
        const [ux, uy] = [(after.x - before.x) / length, (after.y - before.y) / length];
        const [a, b] = [distance(before, p) / 3, distance(p, after) / 3];
        return { ...p, in: a > 0 ? { x: p.x - ux * a, y: p.y - uy * a } : null, out: b > 0 ? { x: p.x + ux * b, y: p.y + uy * b } : null };
      }),
    };
  });

/** Paths without a line left are removed. The result is empty when nothing remains. */
export const removePoint = (paths: readonly SubPath[], at: PathAddress): SubPath[] =>
  changeSub(paths, at.path, (s) => ({ ...s, points: s.points.filter((_, i) => i !== at.point) })).filter((s) => s.points.length > 1);

/** Adds a point without changing the line. `segment` counts as in `segmentsOf`. */
export const splitSegment = (paths: readonly SubPath[], path: number, segment: number, t: number): SubPath[] =>
  changeSub(paths, path, (s) => {
    const found = segmentsOf(s)[segment];
    if (!found) return s;
    const points = [...s.points];
    const nextIndex = (segment + 1) % points.length;
    if (!found.from.out && !found.to.in) {
      points.splice(segment + 1, 0, corner(mix(found.from, found.to, t)));
      return { ...s, points };
    }
    const [a, b, c, d] = cubicOf(found);
    const [ab, bc, cd] = [mix(a, b, t), mix(b, c, t), mix(c, d, t)];
    const [abc, bcd] = [mix(ab, bc, t), mix(bc, cd, t)];
    points[segment] = { ...found.from, out: ab };
    points[nextIndex] = { ...found.to, in: cd };
    points.splice(segment + 1, 0, { ...mix(abc, bcd, t), in: abc, out: bcd });
    return { ...s, points };
  });

const STEPS = 24;

/** The place on the line that is closest to a point. */
export function nearestOn(paths: readonly SubPath[], p: Point): { path: number; segment: number; t: number; distance: number } | null {
  let best: { path: number; segment: number; t: number; distance: number } | null = null;
  paths.forEach((s, path) =>
    segmentsOf(s).forEach((piece, segment) => {
      const c = cubicOf(piece);
      const straight = !piece.from.out && !piece.to.in;
      const steps = straight ? 1 : STEPS;
      let a = c[0];
      for (let i = 1; i <= steps; i++) {
        const b = straight ? c[3] : pointOn(c, i / steps);
        const length = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
        const k = length > 0 ? Math.min(1, Math.max(0, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / length)) : 0;
        const away = distance(p, mix(a, b, k));
        if (!best || away < best.distance) best = { path, segment, t: (i - 1 + k) / steps, distance: away };
        a = b;
      }
    }));
  return best;
}

/** Straight pieces that follow the line closely. */
export const flatten = (s: SubPath): Point[] => {
  const [start] = s.points;
  return start ? [plain(start), ...segmentsOf(s).flatMap((piece) => (piece.from.out || piece.to.in ? Array.from({ length: STEPS }, (_, i) => pointOn(cubicOf(piece), (i + 1) / STEPS)) : [plain(piece.to)]))] : [];
};

/** Whether a point is on the filled area. */
export function isInside(paths: readonly SubPath[], p: Point, rule: PathNode["fillRule"]): boolean {
  let winding = 0;
  let crossings = 0;
  for (const s of paths) {
    const line = flatten(s);
    line.forEach((a, i) => {
      const b = line[(i + 1) % line.length] ?? a;
      if (a.y > p.y === b.y > p.y || p.x >= a.x + ((p.y - a.y) / (b.y - a.y)) * (b.x - a.x)) return;
      crossings++;
      winding += b.y > a.y ? 1 : -1;
    });
  }
  return rule === "evenodd" ? crossings % 2 === 1 : winding !== 0;
}

// Path data, as in SVG

const NUMBERS: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

/** Pieces of a circle for an arc, as in the implementation notes of SVG. */
function arc(from: Point, rx: number, ry: number, turn: number, large: boolean, sweep: boolean, to: Point): Cubic[] {
  const same = distance(from, to) < 1e-9;
  if (same || rx === 0 || ry === 0) return same ? [] : [[from, from, to, to]];
  const phi = (turn * Math.PI) / 180;
  const [cos, sin] = [Math.cos(phi), Math.sin(phi)];
  const [dx, dy] = [(from.x - to.x) / 2, (from.y - to.y) / 2];
  const [x1, y1] = [cos * dx + sin * dy, -sin * dx + cos * dy];
  let [a, b] = [Math.abs(rx), Math.abs(ry)];
  const size = Math.sqrt((x1 / a) ** 2 + (y1 / b) ** 2);
  if (size > 1) [a, b] = [a * size, b * size];
  const top = Math.max(0, a * a * b * b - a * a * y1 * y1 - b * b * x1 * x1);
  const k = (large === sweep ? -1 : 1) * Math.sqrt(top / (a * a * y1 * y1 + b * b * x1 * x1));
  const [cx1, cy1] = [(k * a * y1) / b, (-k * b * x1) / a];
  const [cx, cy] = [cos * cx1 - sin * cy1 + (from.x + to.x) / 2, sin * cx1 + cos * cy1 + (from.y + to.y) / 2];
  const start = Math.atan2((y1 - cy1) / b, (x1 - cx1) / a);
  let sweepAngle = Math.atan2((-y1 - cy1) / b, (-x1 - cx1) / a) - start;
  if (sweep && sweepAngle < 0) sweepAngle += Math.PI * 2;
  if (!sweep && sweepAngle > 0) sweepAngle -= Math.PI * 2;
  const count = Math.max(1, Math.ceil(Math.abs(sweepAngle) / (Math.PI / 2) - 1e-6));
  const step = sweepAngle / count;
  const reach = (4 / 3) * Math.tan(step / 4);
  const place = (x: number, y: number): Point => ({ x: cx + cos * a * x - sin * b * y, y: cy + sin * a * x + cos * b * y });
  return Array.from({ length: count }, (_, i): Cubic => {
    const [t0, t1] = [start + step * i, start + step * (i + 1)];
    return [
      place(Math.cos(t0), Math.sin(t0)), place(Math.cos(t0) - reach * Math.sin(t0), Math.sin(t0) + reach * Math.cos(t0)),
      place(Math.cos(t1) + reach * Math.sin(t1), Math.sin(t1) - reach * Math.cos(t1)), i === count - 1 ? to : place(Math.cos(t1), Math.sin(t1)),
    ];
  });
}

/** The way back to the start is implied. A second point in the same place would only be in the way. */
export function closeLoop(points: PathPoint[]): PathPoint[] {
  const [first, last] = [points[0], points.at(-1)];
  return first && last && points.length > 2 && distance(first, last) < 1e-6 ? [{ ...first, in: last.in }, ...points.slice(1, -1)] : points;
}

/** Reads path data up to the first mistake, as browsers do. */
export function parsePath(data: string): SubPath[] {
  const paths: SubPath[] = [];
  let points: PathPoint[] = [];
  let at: Point = { x: 0, y: 0 };
  let start: Point = at;
  /** Control point of the last curve, for its smooth continuation. */
  let control: { kind: "C" | "Q"; point: Point } | null = null;
  const finish = (closed: boolean) => {
    if (closed) points = closeLoop(points);
    if (points.length > 1) paths.push({ closed, points });
    points = [];
  };
  const curve = (b: Point, c: Point, d: Point) => {
    const last = points.at(-1);
    if (last && distance(last, b) > 1e-9) points[points.length - 1] = { ...last, out: plain(b) };
    points.push({ x: d.x, y: d.y, in: distance(c, d) > 1e-9 ? plain(c) : null, out: null });
    at = d;
  };
  let rest = data;
  let command = "";
  const flagged = /^[\s,]*([01])/;
  const number = /^[\s,]*([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/;
  for (;;) {
    const letter = /^[\s,]*([MLHVCSQTAZmlhvcsqtaz])/.exec(rest);
    if (letter) {
      command = letter[1] ?? "";
      rest = rest.slice(letter[0].length);
    } else if (command.toUpperCase() === "Z" || !number.test(rest)) break;
    const kind = command.toUpperCase();
    if (command === "" || (paths.length === 0 && points.length === 0 && kind !== "M")) break;
    const v: number[] = [];
    for (let i = 0; i < (NUMBERS[kind] ?? 0); i++) {
      const m = (kind === "A" && (i === 3 || i === 4) ? flagged : number).exec(rest);
      if (!m) break;
      v.push(Number(m[1]));
      rest = rest.slice(m[0].length);
    }
    if (v.length < (NUMBERS[kind] ?? 0)) break;
    const from: Point = command === kind ? { x: 0, y: 0 } : at;
    const pair = (i: number): Point => ({ x: (v[i] ?? 0) + from.x, y: (v[i + 1] ?? 0) + from.y });
    if (kind !== "M" && kind !== "Z" && points.length === 0) points.push(corner(at));
    const before: typeof control = control;
    control = null;
    const mirrored = (of: "C" | "Q"): Point => (before?.kind === of ? { x: 2 * at.x - before.point.x, y: 2 * at.y - before.point.y } : at);
    const quadratic = (q: Point, to: Point) => {
      control = { kind: "Q", point: q };
      curve(mix(at, q, 2 / 3), mix(to, q, 2 / 3), to);
    };
    switch (kind) {
      case "M":
        finish(false);
        at = start = pair(0);
        points.push(corner(at));
        command = command === "M" ? "L" : "l";
        break;
      case "L":
      case "H":
      case "V": {
        at = kind === "L" ? pair(0) : kind === "H" ? { x: (v[0] ?? 0) + from.x, y: at.y } : { x: at.x, y: (v[0] ?? 0) + from.y };
        points.push(corner(at));
        break;
      }
      case "C":
        control = { kind: "C", point: pair(2) };
        curve(pair(0), pair(2), pair(4));
        break;
      case "S": {
        const first = mirrored("C");
        control = { kind: "C", point: pair(0) };
        curve(first, pair(0), pair(2));
        break;
      }
      case "Q":
        quadratic(pair(0), pair(2));
        break;
      case "T":
        quadratic(mirrored("Q"), pair(0));
        break;
      case "A":
        for (const c of arc(at, v[0] ?? 0, v[1] ?? 0, v[2] ?? 0, v[3] === 1, v[4] === 1, pair(5))) curve(c[1], c[2], c[3]);
        break;
      case "Z":
        finish(true);
        at = start;
        break;
    }
  }
  finish(false);
  return paths;
}

const short = (v: number) => `${Math.round(v * 1000) / 1000}`;
/** Path data in pixels, from the top left corner of the frame. */
export const pathData = (local: readonly SubPath[]): string =>
  local.map((s) => {
    const [start] = s.points;
    if (!start) return "";
    const pieces = segmentsOf(s).map((piece) => {
      if (!piece.from.out && !piece.to.in) return `L${short(piece.to.x)} ${short(piece.to.y)}`;
      const [, b, c, d] = cubicOf(piece);
      return `C${[b, c, d].flatMap((p) => [short(p.x), short(p.y)]).join(" ")}`;
    });
    return `M${short(start.x)} ${short(start.y)}${pieces.join("")}${s.closed ? "Z" : ""}`;
  }).join("");

/** What drawing on a 2D canvas, on the GPU and in files have in common. */
export interface PathSink {
  moveTo(x: number, y: number): unknown;
  lineTo(x: number, y: number): unknown;
  bezierCurveTo(bx: number, by: number, cx: number, cy: number, x: number, y: number): unknown;
  closePath(): unknown;
}
export function tracePath(sink: PathSink, local: readonly SubPath[]): void {
  for (const s of local) {
    const [start] = s.points;
    if (!start) continue;
    sink.moveTo(start.x, start.y);
    for (const [i, piece] of segmentsOf(s).entries()) {
      if (!piece.from.out && !piece.to.in) {
        // Closing the path draws the last straight line.
        if (i < s.points.length - 1) sink.lineTo(piece.to.x, piece.to.y);
      }
      else {
        const [, b, c, d] = cubicOf(piece);
        sink.bezierCurveTo(b.x, b.y, c.x, c.y, d.x, d.y);
      }
    }
    if (s.closed) sink.closePath();
  }
}

// Freehand

/** Leaves out points that hardly change the line. */
function simplify(points: readonly Point[], tolerance: number): Point[] {
  const keep = new Set([0, points.length - 1]);
  const stack: [number, number][] = [[0, points.length - 1]];
  for (let range = stack.pop(); range; range = stack.pop()) {
    const [from, to] = range;
    const [a, b] = [points[from], points[to]];
    if (!a || !b) continue;
    const length = distance(a, b);
    let [far, index] = [tolerance, -1];
    for (let i = from + 1; i < to; i++) {
      const p = points[i];
      if (!p) continue;
      const away = length < 1e-9 ? distance(a, p) : Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / length;
      if (away > far) [far, index] = [away, i];
    }
    if (index < 0) continue;
    keep.add(index);
    stack.push([from, index], [index, to]);
  }
  return points.filter((_, i) => keep.has(i));
}

/** A smooth line through what was drawn by hand. Ends that nearly meet are joined. */
export function drawnPath(raw: readonly Point[], tolerance: number): SubPath | null {
  const closed = raw.length > 8 && distance(raw[0] as Point, raw.at(-1) as Point) < tolerance * 6;
  let points = simplify(raw, tolerance);
  if (closed && points.length > 3) points = points.slice(0, -1);
  if (points.length < 2) return null;
  const at = (i: number) => points[closed ? (i + points.length) % points.length : Math.min(points.length - 1, Math.max(0, i))] as Point;
  return {
    closed,
    points: points.map((p, i) => {
      const [a, b] = [at(i - 1), at(i + 1)];
      const span = distance(a, b) || 1;
      const reach = (d: number) => d / 3 / span;
      const [before, after] = [reach(distance(a, p)), reach(distance(p, b))];
      return {
        ...plain(p),
        in: closed || i > 0 ? { x: p.x - (b.x - a.x) * before, y: p.y - (b.y - a.y) * before } : null,
        out: closed || i < points.length - 1 ? { x: p.x + (b.x - a.x) * after, y: p.y + (b.y - a.y) * after } : null,
      };
    }),
  };
}

// Shapes

export const ellipsePath = (cx: number, cy: number, rx: number, ry: number): SubPath => {
  const k = 0.5522847498;
  const point = (x: number, y: number, tx: number, ty: number): PathPoint => ({
    x: cx + x * rx, y: cy + y * ry, in: { x: cx + (x - tx * k) * rx, y: cy + (y - ty * k) * ry }, out: { x: cx + (x + tx * k) * rx, y: cy + (y + ty * k) * ry },
  });
  return { closed: true, points: [point(0, -1, 1, 0), point(1, 0, 0, 1), point(0, 1, -1, 0), point(-1, 0, 0, -1)] };
};

/** Radii: top left, top right, bottom right, bottom left. They have to fit already. */
export function rectPath({ x, y, width: w, height: h }: Rect, radii: readonly [number, number, number, number] = [0, 0, 0, 0], ry = radii): SubPath {
  const k = 1 - 0.5522847498;
  const corners: [Point, number, number, Point, Point][] = [
    [{ x, y }, radii[0], ry[0], { x: 0, y: 1 }, { x: 1, y: 0 }], [{ x: x + w, y }, radii[1], ry[1], { x: -1, y: 0 }, { x: 0, y: 1 }],
    [{ x: x + w, y: y + h }, radii[2], ry[2], { x: 0, y: -1 }, { x: -1, y: 0 }], [{ x, y: y + h }, radii[3], ry[3], { x: 1, y: 0 }, { x: 0, y: -1 }],
  ];
  return {
    closed: true,
    points: corners.flatMap(([c, a, b, before, after]) => {
      if (a <= 0 || b <= 0) return [corner(c)];
      const place = (d: Point, part: number): Point => ({ x: c.x + d.x * a * part, y: c.y + d.y * b * part });
      return [{ ...place(before, 1), in: null, out: place(before, k) }, { ...place(after, 1), in: place(after, k), out: null }];
    }),
  };
}

export const polygonPath = (points: readonly Point[], closed = true): SubPath => ({ closed, points: points.map(corner) });

/** The same shape as an outline whose points can be moved. */
export function shapeToPath(n: ShapeNode): PathNode {
  const { width: w, height: h, shape, cornerRadii, type: _type, ...rest } = n;
  const outline = (): SubPath => {
    switch (shape) {
      case "ellipse": return ellipsePath(w / 2, h / 2, w / 2, h / 2);
      case "triangle": return polygonPath([{ x: w / 2, y: 0 }, { x: w, y: h }, { x: 0, y: h }]);
      case "diamond": return polygonPath([{ x: w / 2, y: 0 }, { x: w, y: h / 2 }, { x: w / 2, y: h }, { x: 0, y: h / 2 }]);
      case "line": return polygonPath([{ x: 0, y: h / 2 }, { x: w, y: h / 2 }], false);
      case "star": return polygonPath(Array.from({ length: 10 }, (_, i) => {
        const [r, t] = [i % 2 === 0 ? 1 : 0.42, (Math.PI * i) / 5 - Math.PI / 2];
        return { x: w / 2 + (Math.cos(t) * r * w) / 2, y: h / 2 + (Math.sin(t) * r * h) / 2 };
      }));
      case "rectangle": {
        const [a, b, c, d] = cornerRadii;
        const ratio = (length: number, sum: number) => (sum > length ? length / sum : 1);
        const k = Math.min(ratio(w, a + b), ratio(h, b + c), ratio(w, c + d), ratio(h, d + a));
        return rectPath({ x: 0, y: 0, width: w, height: h }, [a * k, b * k, c * k, d * k]);
      }
    }
  };
  const node: PathNode = { ...rest, width: w, height: h, type: "path", paths: [], fillRule: "nonzero", scaleStroke: false };
  return reshape(node, [outline()]);
}
