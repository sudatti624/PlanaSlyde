import { describe, expect, it } from "vitest";
import { boundsOf, cornersOf, normalizeDegrees, type Frame } from "./geometry";
import { handlePosition, HANDLES, resizeFrame, rotateFrame, scaleFrameWithin, selectionFrame, type Handle } from "./transform";
import { snapRect } from "./snap";
import { fitRect, toScreen, toWorld, zoomAt } from "./viewport";

const frame = (rotation = 0): Frame => ({ x: 100, y: 50, width: 200, height: 100, rotation });
const opposite: Record<Handle, Handle> = { nw: "se", n: "s", ne: "sw", e: "w", se: "nw", s: "n", sw: "ne", w: "e" };

describe("frames", () => {
  it("computes the bounds of a rotated frame", () => {
    const b = boundsOf(frame(90));
    expect(b.x).toBeCloseTo(150);
    expect(b.y).toBeCloseTo(0);
    expect(b.width).toBeCloseTo(100);
    expect(b.height).toBeCloseTo(200);
  });

  it("normalises angles", () => {
    expect(normalizeDegrees(270)).toBe(-90);
    expect(normalizeDegrees(-180)).toBe(180);
    expect(normalizeDegrees(720)).toBe(0);
  });
});

describe("resizeFrame", () => {
  for (const rotation of [0, 30, 90, -135])
    for (const handle of HANDLES)
      it(`keeps the opposite side fixed: ${handle} at ${rotation}°`, () => {
        const before = frame(rotation);
        const after = resizeFrame(before, handle, { x: 17, y: -9 });
        const a = handlePosition(before, opposite[handle]);
        const b = handlePosition(after, opposite[handle]);
        expect(b.x).toBeCloseTo(a.x);
        expect(b.y).toBeCloseTo(a.y);
      });

  it("keeps the aspect ratio and never inverts", () => {
    const scaled = resizeFrame(frame(), "se", { x: 100, y: 0 }, { keepAspect: true });
    expect(scaled.width / scaled.height).toBeCloseTo(2);
    expect(scaled.width).toBeCloseTo(300);
    const tiny = resizeFrame(frame(), "se", { x: -9999, y: -9999 });
    expect(tiny.width).toBeGreaterThan(0);
    expect(tiny.height).toBeGreaterThan(0);
  });

  it("resizes from the centre", () => {
    const r = resizeFrame(frame(), "e", { x: 10, y: 0 }, { fromCenter: true });
    expect(r).toMatchObject({ x: 90, width: 220, height: 100 });
  });

  it("does not force a height on horizontal lines", () => {
    expect(resizeFrame({ ...frame(), height: 0 }, "e", { x: 10, y: 0 }).height).toBe(0);
  });
});

describe("selection transforms", () => {
  it("rotates around a shared pivot", () => {
    const r = rotateFrame({ x: 0, y: 0, width: 10, height: 10, rotation: 0 }, 180, { x: 10, y: 5 });
    expect(r.x).toBeCloseTo(10);
    expect(r.rotation).toBe(180);
  });

  it("scales members with the selection box", () => {
    const from = selectionFrame([frame(), { ...frame(), x: 500 }]);
    if (!from) throw new Error("no frame");
    const r = scaleFrameWithin({ ...frame(), x: 500 }, from, { ...from, width: from.width * 2 });
    expect(r).toMatchObject({ x: 900, width: 400, height: 100 });
  });

  it("returns corners clockwise from the top left", () => {
    expect(cornersOf(frame())[2]).toEqual({ x: 300, y: 150 });
  });
});

describe("snapRect", () => {
  const target = { x: 0, y: 0, width: 1920, height: 1080 };
  it("snaps to the centre and reports a guide", () => {
    const r = snapRect({ x: 857, y: 300, width: 200, height: 100 }, [target], 6);
    expect(r.dx).toBe(3);
    expect(r.dy).toBe(0);
    expect(r.guides).toEqual([{ axis: "x", position: 960, start: 0, end: 1080 }]);
  });
  it("does nothing beyond the threshold or without targets", () => {
    expect(snapRect({ x: 820, y: 300, width: 200, height: 100 }, [target], 6).guides).toEqual([]);
    expect(snapRect({ x: 0, y: 0, width: 1, height: 1 }, [], 6)).toEqual({ dx: 0, dy: 0, guides: [] });
  });
});

describe("viewport", () => {
  it("keeps the anchor in place while zooming", () => {
    const v = { x: 30, y: -20, zoom: 0.5 };
    const anchor = { x: 400, y: 300 };
    const p = toWorld(anchor, v);
    const s = toScreen(p, zoomAt(v, 2, anchor));
    expect(s.x).toBeCloseTo(400);
    expect(s.y).toBeCloseTo(300);
  });
  it("centres content between the insets", () => {
    const v = fitRect({ x: 0, y: 0, width: 100, height: 100 }, { width: 500, height: 200 }, { top: 0, right: 0, bottom: 0, left: 100 });
    expect(v).toEqual({ zoom: 2, x: 200, y: 0 });
  });
});
