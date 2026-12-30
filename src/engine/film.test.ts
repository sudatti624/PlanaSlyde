import { describe, expect, it } from "vitest";
import { createAnimation } from "./animation";
import { insertSlide } from "./commands";
import { createDocument, createShape, createSlide } from "./factory";
import { filmFrame, loudness, mixSound, planFilm, sourceTime } from "./film";
import { updateEdge } from "./flow";
import type { AssetInfo, Playback, SceneNode } from "./model";

const A = "a".repeat(64);
const media = (type: "video" | "audio", playback: Partial<Playback>, across = false): SceneNode => ({
  ...createShape("m", "rectangle", { x: 0, y: 0, width: 10, height: 10 }), type, assetId: A, posterId: null, fit: "cover", across, hidden: false, color: "#000000",
  playback: { start: "auto", loop: false, volume: 0.5, from: 0, to: null, ...playback },
} as unknown as SceneNode);

function make(nodes: SceneNode[], animations: (ids: string[]) => ReturnType<typeof createAnimation>[] = () => []) {
  let doc = createDocument("t", "one");
  const first = doc.slides[doc.slideOrder[0] ?? ""];
  if (!first) throw new Error();
  Object.assign(first, { nodes, animations: animations(nodes.map((n) => n.id)) });
  doc = insertSlide({ ...doc, assets: { [A]: { id: A, mime: "video/mp4", name: "", byteLength: 1, width: 10, height: 10, duration: 3000 } as AssetInfo } }, createSlide("two"), first.id);
  const edge = doc.flow.edges[0];
  if (edge) doc = { ...doc, flow: updateEdge(doc.flow, edge.id, { transition: { ...edge.transition, type: "fade", duration: 400 } }) };
  return doc;
}

describe("films", () => {
  it("goes on after every step, and on to the next slide", () => {
    const shape = createShape("s", "rectangle", { x: 0, y: 0, width: 10, height: 10 });
    const doc = make([shape], ([id = ""]) => [{ ...createAnimation(id, "in", "fade"), duration: 500 }]);
    const film = planFilm(doc, { pause: 1000, slideId: null });
    // Pause, step, pause, transition, pause.
    expect(film.scenes.map((s) => [s.start, s.end, s.next, s.starts])).toEqual([[0, 2500, 2900, [0, 1000]], [2900, 3900, 3900, [2900]]]);
    expect(film.duration).toBe(3900);
    const visible = (t: number) => filmFrame(film, t, false)?.poses.get(doc.slideOrder[0] ?? "")?.get(shape.id)?.visible;
    expect([visible(500), visible(1100), visible(2400)]).toEqual([false, true, true]);
    expect(filmFrame(film, 2700, false)?.transition).toMatchObject({ from: doc.slideOrder[0], to: doc.slideOrder[1] });
    expect(filmFrame(film, 3000, false)).toMatchObject({ current: doc.slideOrder[1], transition: null });
    expect(planFilm(doc, { pause: 1000, slideId: doc.slideOrder[1] ?? "" }).duration).toBe(1000);
  });

  it("leaves out parts that are too short to be repeated", () => {
    expect(planFilm(make([media("video", { loop: true, to: 1e-9 })]), { pause: 1000, slideId: null }).cues).toEqual([]);
  });

  it("waits for videos, but not for endless ones", () => {
    const once = planFilm(make([media("video", {})]), { pause: 1000, slideId: null });
    expect(once.scenes[0]?.end).toBe(4000);
    expect(once.cues[0]).toMatchObject({ start: 0, stop: 3000, gone: 4400, fade: null });
    const [cue] = once.cues;
    if (!cue) throw new Error();
    expect([-1, 0, 1500, 4300, 4400].map((t) => sourceTime(cue, t))).toEqual([null, 0, 1500, 2999, null]);
    const loop = planFilm(make([media("video", { loop: true, from: 500, to: 1500 })]), { pause: 3000, slideId: null });
    expect(loop.scenes[0]?.end).toBe(3000);
    const [again] = loop.cues;
    if (!again) throw new Error();
    expect([0, 999, 1200].map((t) => sourceTime(again, t))).toEqual([500, 1499, 700]);
    // Fades while the slide goes.
    expect([2900, 3200, 3400].map((t) => loudness(again, t))).toEqual([0.5, 0.25, 0]);
  });

  it("starts media on click after the last step, one after the other", () => {
    const film = planFilm(make([media("video", { start: "click" }), media("audio", { start: "click" })]), { pause: 1000, slideId: null });
    expect(film.cues.map((c) => [c.start, c.stop])).toEqual([[1000, 4000], [5000, 8000]]);
    expect(film.scenes[0]?.end).toBe(9000);
  });

  it("lets music go on over the slides", () => {
    const film = planFilm(make([media("audio", { loop: true }, true)]), { pause: 1000, slideId: null });
    expect(film.duration).toBe(2400);
    expect(film.cues[0]).toMatchObject({ start: 0, stop: 2400, fade: { from: 1800, to: 2400 } });
  });

  it("starts a video when its object has appeared", () => {
    const film = planFilm(make([media("video", {})], ([id = ""]) => [{ ...createAnimation(id, "in", "fade"), delay: 200 }]), { pause: 1000, slideId: null });
    expect(film.cues[0]?.start).toBe(1200);
    expect(film.scenes[0]?.end).toBe(1200 + 3000 + 1000);
  });

  it("mixes sounds of other rates", () => {
    const tone = (rate: number, n: number) => Float32Array.from({ length: n }, (_, i) => Math.sin((2 * Math.PI * 440 * i) / rate));
    const out = [new Float32Array(4800), new Float32Array(4800)];
    mixSound(out, 48_000, 0, [tone(44_100, 6000)], 44_100, 0, 0.01, () => 0.5);
    const wanted = (i: number) => 0.5 * Math.sin(2 * Math.PI * 440 * (0.01 + i / 48_000));
    for (let i = 0; i < 4800; i += 97) expect(out[1]?.[i]).toBeCloseTo(wanted(i), 3);
  });
});
