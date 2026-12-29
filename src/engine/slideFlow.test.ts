import { describe, expect, it } from "vitest";
import { insertSlide } from "./commands";
import { bezierEase, EASINGS } from "./easing";
import { createDocument, createSlide } from "./factory";
import * as flow from "./flow";
import { hitTestFlow, outPort, slideRect } from "./flowGeometry";
import { DEFAULT_TRANSITION, TRANSITION_TYPES, type PlanaDocument } from "./model";
import { cameraBounds, evaluateTransition, flyCamera, type Layer } from "./transition";

function sample(count: number): PlanaDocument {
  let doc = createDocument("t", "1");
  for (let i = 1; i < count; i++) doc = insertSlide(doc, createSlide(`${i + 1}`), doc.slideOrder.at(-1) ?? null);
  return doc;
}

describe("easing", () => {
  it("starts at 0, ends at 1 and rises", () => {
    for (const points of Object.values(EASINGS)) {
      const values = Array.from({ length: 21 }, (_, i) => bezierEase(points, i / 20));
      expect(values[0]).toBe(0);
      expect(values.at(-1)).toBe(1);
      expect(values.every((v, i) => i === 0 || v >= (values[i - 1] ?? 0))).toBe(true);
    }
    expect(bezierEase(EASINGS.linear, 0.3)).toBeCloseTo(0.3);
    expect(bezierEase(EASINGS.easeInOut, 0.5)).toBeCloseTo(0.5);
  });
});

describe("connections", () => {
  it("branches, changes the default and passes it on", () => {
    const doc = sample(3);
    const [a, b, c] = doc.slideOrder as [string, string, string];
    let f = flow.connect(doc.flow, a, c);
    expect(flow.connect(f, a, c)).toBe(f);
    expect(flow.connect(f, a, a)).toBe(f);
    const branch = f.edges.at(-1)?.id ?? "";
    expect(flow.defaultRoute(f)).toEqual([a, b, c]);
    f = flow.setDefaultEdge(f, branch);
    expect(flow.defaultRoute(f)).toEqual([a, c]);
    expect(flow.defaultRoute(flow.disconnect(f, branch))).toEqual([a, b, c]);
  });
  it("reports unreachable slides and loops that are not marked", () => {
    const doc = sample(3);
    const [a, b, c] = doc.slideOrder as [string, string, string];
    expect(flow.flowIssues(doc.flow, doc.slideOrder)).toEqual([]);
    const cut = flow.disconnect(doc.flow, flow.defaultEdge(doc.flow, a)?.id ?? "");
    expect(flow.flowIssues(cut, doc.slideOrder)).toEqual([{ kind: "unreachable", slideId: b }, { kind: "unreachable", slideId: c }]);
    const looped = flow.connect(doc.flow, c, a);
    const [issue] = flow.flowIssues(looped, doc.slideOrder);
    expect(issue).toMatchObject({ kind: "loop", slideId: c });
    expect(flow.flowIssues(flow.updateEdge(looped, looped.edges.at(-1)?.id ?? "", { allowLoop: true }), doc.slideOrder)).toEqual([]);
  });
  it("arranges branches without overlap and keeps the playback order", () => {
    const doc = sample(5);
    const [a, , , , e] = doc.slideOrder as [string, string, string, string, string];
    const f = flow.connect(flow.moveSlides(doc.flow, doc.slideOrder, -5000, 3), a, e);
    const next = flow.arrange(f, doc.slideOrder, doc.slideSize);
    expect(new Set(Object.values(next.positions).map((p) => `${p.x},${p.y}`)).size).toBe(5);
    expect(next.positions[a]).toEqual({ x: 0, y: 0 });
    expect(next.edges).toBe(f.edges);
  });
  it("finds ports, slides and connections", () => {
    const doc = sample(2);
    const [a, b] = doc.slideOrder as [string, string];
    const port = outPort(slideRect(doc, a));
    expect(hitTestFlow(doc, port, 10)).toEqual({ kind: "port", slideId: a });
    expect(hitTestFlow(doc, { x: 100, y: 100 }, 10)).toEqual({ kind: "slide", slideId: a });
    expect(hitTestFlow(doc, { x: port.x + 120, y: port.y }, 10)).toEqual({ kind: "edge", edgeId: doc.flow.edges[0]?.id });
    expect(hitTestFlow(doc, { x: port.x + 120, y: port.y + 200 }, 10)).toBeNull();
    expect(doc.flow.edges[0]?.to).toBe(b);
  });
});

describe("transitions", () => {
  const from = { x: 0, y: 0, width: 1920, height: 1080 };
  const to = { x: 2160, y: 1320, width: 1920, height: 1080 };

  it("lets slides without a background go instead of covering them", () => {
    for (const type of TRANSITION_TYPES.filter((x) => x !== "camera" && x !== "morph" && x !== "none"))
      for (const direction of ["left", "right", "up", "down"] as const) {
        const at = (time: number) => {
          const frame = evaluateTransition({ ...DEFAULT_TRANSITION, type, direction }, from, to, time, true);
          return frame.kind === "layers" ? frame.layers : [];
        };
        const area = (l?: Layer) => (l ? l.alpha * (l.clip ? l.clip.width * l.clip.height : 1) * (1 - Math.min(1, Math.abs(l.x) + Math.abs(l.y))) : 0);
        expect(area(at(0)[0])).toBeCloseTo(1);
        expect(area(at(0)[1])).toBeCloseTo(0);
        expect(area(at(1)[0])).toBeCloseTo(0);
        expect(area(at(1)[1])).toBeCloseTo(1);
        const [old, next] = at(0.4);
        // The two parts of a wipe meet without overlapping.
        if (type === "wipe") {
          expect(area(old) + area(next)).toBeCloseTo(1);
          const horizontal = direction === "left" || direction === "right";
          const [first, second] = [old?.clip, next?.clip].map((c) => (horizontal ? c?.x : c?.y));
          expect(Math.min(first ?? 1, second ?? 1)).toBe(0);
          expect(first).not.toBe(second);
        }
      }
  });

  it("begins with the first and ends with the second slide", () => {
    for (const type of TRANSITION_TYPES) {
      const at = (time: number) => evaluateTransition({ ...DEFAULT_TRANSITION, type, tilt: 20 }, from, to, time);
      const end = at(1);
      if (end.kind === "morph") expect(end.time).toBe(1);
      else if (end.kind === "camera") {
        const start = at(0);
        expect(start.kind === "camera" && start.camera.x).toBeCloseTo(960);
        expect(end.camera.x).toBeCloseTo(3120);
        expect(end.camera.y).toBeCloseTo(1860);
        expect(end.camera.width).toBeCloseTo(1920);
        expect(end.camera.rotation).toBeCloseTo(0);
      } else {
        const last = end.layers.at(-1);
        expect(last).toMatchObject({ slide: "to", scale: 1, alpha: 1 });
        expect(Math.abs(last?.x ?? 1)).toBeCloseTo(0);
        if (last?.clip) expect(last.clip).toEqual({ x: 0, y: 0, width: 1, height: 1 });
      }
    }
  });
  it("pulls the camera back on the way, more for longer flights", () => {
    const view = (x: number) => ({ x, y: 0, width: 1920, rotation: 0 });
    const peak = (distance: number, lift = 1) => Math.max(...Array.from({ length: 21 }, (_, i) => flyCamera(view(0), view(distance), lift, i / 20).width));
    expect(peak(2160)).toBeGreaterThan(1920 * 1.2);
    expect(peak(8000)).toBeGreaterThan(peak(2160));
    expect(peak(2160, 2)).toBeGreaterThan(peak(2160));
    expect(peak(2160, 0)).toBeCloseTo(1920);
  });
  it("survives slides at the same place", () => {
    const c = { x: 5, y: 5, width: 100, rotation: 0 };
    expect(flyCamera(c, c, 1, 0.5)).toEqual(c);
    expect(cameraBounds({ ...c, rotation: 90 }, 2)).toMatchObject({ height: 100 });
  });
});
