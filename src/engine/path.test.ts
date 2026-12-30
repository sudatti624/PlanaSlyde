import { describe, expect, it } from "vitest";
import { createPath, createShape, solid } from "./factory";
import { hitTestNode } from "./hitTest";
import { drawnPath, flatten, isInside, localPath, mapPath, moveHandle, movePoint, nearestOn, parsePath, pathBounds, pathData, removePoint, reshape, shapeToPath, splitSegment, strokeWidthOf, toggleSmooth, worldPath } from "./path";
import { readSvgShapes } from "./svgShapes";

const round = (v: unknown): unknown => JSON.parse(JSON.stringify(v, (_, x: unknown) => (typeof x === "number" ? Math.round(x * 100) / 100 + 0 : x)));

describe("path data", () => {
  it("reads all commands", () => {
    expect(pathData(parsePath("M0 0h10v10H0z"))).toBe("M0 0L10 0L10 10L0 10L0 0Z");
    expect(pathData(parsePath("m10,10 5-5.5.5.5"))).toBe("M10 10L15 4.5L15.5 5");
    expect(pathData(parsePath("M0 0C0 1 1 2 2 2S4 3 4 4"))).toBe("M0 0C0 1 1 2 2 2C3 2 4 3 4 4");
    expect(pathData(parsePath("M0 0Q3 0 3 3T6 6"))).toBe("M0 0C2 0 3 1 3 3C3 5 4 6 6 6");
    expect(parsePath("M0 0L1 1M5 5L6 6zL9 9")).toHaveLength(3);
  });
  it("turns arcs into curves, also with flags without spaces", () => {
    const [circle] = parsePath("M0 5a5 5 0 1110 0a5 5 0 01-10 0z");
    const line = flatten(circle as never);
    for (const p of line) expect(Math.hypot(p.x - 5, p.y - 5)).toBeCloseTo(5, 1);
    expect(round(pathBounds([circle as never]))).toEqual({ x: 0, y: 0, width: 10, height: 10 });
    // Too small radii grow until they reach.
    expect(round(pathBounds(parsePath("M0 0A1 1 0 0 1 10 0")))).toMatchObject({ x: 0, width: 10, height: 5 });
  });
  it("stops at the first mistake", () => {
    expect(pathData(parsePath("M0 0L5 5L nonsense"))).toBe("M0 0L5 5");
    expect(parsePath("L5 5")).toEqual([]);
    expect(parsePath("")).toEqual([]);
  });
});

describe("points", () => {
  const node = () => createPath("p", parsePath("M100 100L200 100L200 200"));
  it("keeps what was not moved in place, also when turned", () => {
    const n = { ...node(), rotation: 30 };
    const before = worldPath(n)[0]?.points[0];
    const after = worldPath(reshape(n, movePoint(localPath(n), { path: 0, point: 2 }, 50, 80)))[0]?.points[0];
    expect(after?.x).toBeCloseTo(before?.x ?? 0);
    expect(after?.y).toBeCloseTo(before?.y ?? 0);
  });
  it("splits a curve without changing it", () => {
    const paths = parsePath("M0 0C0 10 10 10 10 0");
    const split = splitSegment(paths, 0, 0, 0.3);
    expect(split[0]?.points).toHaveLength(3);
    expect(round(pathBounds(split))).toEqual(round(pathBounds(paths)));
  });
  it("adds and removes points of a closed path", () => {
    const square = parsePath("M0 0H10V10H0Z");
    const added = splitSegment(square, 0, 3, 0.5);
    expect(added[0]?.points.at(-1)).toMatchObject({ x: 0, y: 5 });
    expect(removePoint(added, { path: 0, point: 4 })).toEqual(square);
    expect(removePoint(parsePath("M0 0L1 1"), { path: 0, point: 0 })).toEqual([]);
  });
  it("turns corners into curves and back, with handles that move together", () => {
    const paths = parsePath("M0 0L10 0L20 0");
    const at = { path: 0, point: 1 };
    const smooth = toggleSmooth(paths, at);
    expect(round(smooth[0]?.points[1])).toEqual({ x: 10, y: 0, in: { x: 6.67, y: 0 }, out: { x: 13.33, y: 0 } });
    expect(round(moveHandle(smooth, at, "out", { x: 10, y: 5 }, false)[0]?.points[1])).toMatchObject({ in: { x: 10, y: -3.33 }, out: { x: 10, y: 5 } });
    expect(moveHandle(smooth, at, "out", { x: 10, y: 5 }, true)[0]?.points[1]?.in?.y).toBeCloseTo(0);
    expect(toggleSmooth(smooth, at)).toEqual(paths);
  });
  it("finds the closest place", () => {
    expect(nearestOn(parsePath("M0 0H10V10"), { x: 11, y: 5 })).toMatchObject({ path: 0, segment: 1, t: 0.5, distance: 1 });
  });
  it("is hit on its line or its filled area only", () => {
    const n = node();
    expect(hitTestNode(n, { x: 150, y: 101 }, 2)).toBe(true);
    expect(hitTestNode(n, { x: 160, y: 140 }, 2)).toBe(false);
    expect(hitTestNode({ ...n, fill: solid("#000000") }, { x: 160, y: 140 }, 2)).toBe(true);
    const ring = parsePath("M0 0H10V10H0ZM3 3H7V7H3Z");
    expect([isInside(ring, { x: 5, y: 5 }, "evenodd"), isInside(ring, { x: 5, y: 5 }, "nonzero")]).toEqual([false, true]);
  });
  it("keeps the look of an icon when its points are edited", () => {
    const icon = { ...node(), scaleStroke: true, stroke: { color: "#000000", opacity: 1, width: 10 } };
    const edited = reshape(icon, movePoint(localPath(icon), { path: 0, point: 0 }, -100, 0));
    expect([strokeWidthOf(icon), strokeWidthOf(edited), edited.scaleStroke]).toEqual([10, 10, false]);
  });
  it("draws a smooth line through what was drawn by hand", () => {
    const raw = Array.from({ length: 60 }, (_, i) => ({ x: 100 + 50 * Math.cos((i / 59) * Math.PI * 2), y: 100 + 50 * Math.sin((i / 59) * Math.PI * 2) }));
    const path = drawnPath(raw, 1);
    expect(path?.closed).toBe(true);
    expect(path?.points.length).toBeLessThan(30);
    for (const p of flatten(path as never)) expect(Math.abs(Math.hypot(p.x - 100, p.y - 100) - 50)).toBeLessThan(2);
    expect(drawnPath([{ x: 0, y: 0 }], 1)).toBeNull();
  });
  it("keeps the outline of every shape", () => {
    for (const shape of ["rectangle", "ellipse", "triangle", "diamond"] as const) {
      const path = shapeToPath({ ...createShape("s", shape, { x: 10, y: 20, width: 200, height: 100 }), rotation: 15 });
      expect(round([path.x, path.y, path.width, path.height, path.rotation])).toEqual([10, 20, 200, 100, 15]);
    }
    expect(shapeToPath(createShape("l", "line", { x: 0, y: 0, width: 100, height: 0 }))).toMatchObject({ height: 0, fill: null });
  });
});

describe("SVG as shapes", () => {
  const colors = (css: string) => (/^#[0-9a-f]{6}$/i.test(css) ? { color: css.toUpperCase(), opacity: 1 } : css === "red" ? { color: "#FF0000", opacity: 1 } : null);
  it("applies styles, inheritance and transformations", () => {
    const { shapes, width, lost } = readSvgShapes(`<?xml version="1.0"?><!DOCTYPE svg PUBLIC "a" "b"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" width="100" height="100">
      <style>.a, .b { fill: #00ff00 } #c{stroke:red}</style>
      <g transform="translate(1 1)" fill="red" opacity="0.5"><rect width="2" height="2"/><rect class="b" width="2" height="2" transform="scale(2)"/></g>
      <path id="c" d="M0 0L10 10" style="fill:none;stroke-width:0.5"/><text>x</text><rect width="1" height="1" fill="none"/></svg>`, colors);
    expect([width, lost, shapes.length]).toEqual([100, 1, 3]);
    expect(shapes[0]).toMatchObject({ fill: { color: "#FF0000", opacity: 0.5 }, stroke: null });
    expect(pathBounds(shapes[0]?.paths ?? [])).toEqual({ x: 10, y: 10, width: 20, height: 20 });
    expect(shapes[1]).toMatchObject({ fill: { color: "#00FF00" } });
    expect(pathBounds(shapes[1]?.paths ?? [])).toEqual({ x: 10, y: 10, width: 40, height: 40 });
    expect(shapes[2]).toMatchObject({ name: "c", fill: null, stroke: { color: "#FF0000", width: 5 } });
  });
  it("is not slowed down by styles that never end", () => {
    const start = performance.now();
    for (const css of ["a".repeat(500_000), "/* ".repeat(200_000), "a{".repeat(200_000)]) readSvgShapes(`<svg width="1" height="1"><style>${css}</style></svg>`, colors);
    for (const move of ["a".repeat(500_000), "a(".repeat(200_000)]) readSvgShapes(`<svg width="1" height="1"><g transform="${move}"/></svg>`, colors);
    expect(performance.now() - start).toBeLessThan(4000);
  });
  it("reads gradients and references, but never without end", () => {
    const { shapes } = readSvgShapes(`<svg width="10" height="10"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff0000"/><stop offset="100%" style="stop-color:#0000ff"/></linearGradient><circle id="d" r="1"/></defs>
      <use href="#d" x="5" y="5" fill="url(#g)"/><g id="loop"><use href="#loop"/></g></svg>`, colors);
    expect(shapes).toHaveLength(1);
    expect(shapes[0]?.fill).toEqual({ type: "linear", angle: 90, opacity: 1, stops: [{ offset: 0, color: "#FF0000" }, { offset: 1, color: "#0000FF" }] });
    expect(round(pathBounds(mapPath(shapes[0]?.paths ?? [], (p) => p)))).toEqual({ x: 4, y: 4, width: 2, height: 2 });
  });
});
