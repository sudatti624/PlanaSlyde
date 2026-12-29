import { describe, expect, it } from "vitest";
import * as cmd from "./commands";
import { commit, createHistory, HISTORY_LIMIT, redo, seal, undo } from "./history";
import { createDocument, createImage, createShape, createSlide, createText } from "./factory";
import { connect, defaultRoute } from "./flow";
import { hitTest, nodesInRect } from "./hitTest";
import { sniffImageType } from "./imageType";
import { NewerSchemaError } from "./migrations";
import { DEFAULT_TRANSITION, type AssetInfo, type PlanaDocument, type SceneNode } from "./model";
import { deserializeDocument, DocumentFormatError, serializeDocument } from "./serialize";

const rect = (x: number, y = 0, width = 100, height = 100) => ({ x, y, width, height });
const firstSlide = (d: PlanaDocument) => d.slideOrder[0] as string;

function withSlides(count: number) {
  let doc = createDocument("Test", "S1");
  for (let i = 2; i <= count; i++) doc = cmd.insertSlide(doc, createSlide(`S${i}`), doc.slideOrder.at(-1) ?? null);
  return doc;
}
function withNodes(...nodes: SceneNode[]) {
  const doc = createDocument("Test", "S1");
  return cmd.addNodes(doc, firstSlide(doc), nodes);
}
const names = (d: PlanaDocument) => d.slides[firstSlide(d)]?.nodes.map((n) => n.name).join("");

describe("slides and flow", () => {
  it("connects new slides in playback order", () => {
    const doc = withSlides(4);
    expect(defaultRoute(doc.flow)).toEqual(doc.slideOrder);
  });
  it("splices a slide inserted in the middle", () => {
    const doc = withSlides(3);
    const extra = createSlide("X");
    const next = cmd.insertSlide(doc, extra, doc.slideOrder[0] ?? null);
    expect(next.slideOrder[1]).toBe(extra.id);
    expect(defaultRoute(next.flow)).toEqual(next.slideOrder);
    expect(new Set(Object.values(next.flow.positions).map((p) => p.x)).size).toBe(4);
  });
  it("bridges the gap when a slide is removed, including the start", () => {
    let doc = withSlides(4);
    doc = cmd.removeSlide(doc, doc.slideOrder[1] ?? "");
    expect(defaultRoute(doc.flow)).toEqual(doc.slideOrder);
    doc = cmd.removeSlide(doc, doc.slideOrder[0] ?? "");
    expect(defaultRoute(doc.flow)).toEqual(doc.slideOrder);
    expect(Object.keys(doc.flow.positions)).toHaveLength(2);
  });
  it("never removes the last slide", () => {
    const doc = withSlides(1);
    expect(cmd.removeSlide(doc, firstSlide(doc))).toBe(doc);
  });
  it.each([[0, 3], [3, 0], [1, 2], [2, 1]])("moves %i to %i and keeps canvas positions", (from, to) => {
    const doc = withSlides(4);
    const next = cmd.moveSlide(doc, doc.slideOrder[from] ?? "", to);
    expect(next.slideOrder[to]).toBe(doc.slideOrder[from]);
    expect(defaultRoute(next.flow)).toEqual(next.slideOrder);
    expect(next.flow.positions).toEqual(doc.flow.positions);
  });
  it("keeps hand-made connections when the list is reordered", () => {
    const doc = withSlides(4);
    const [a, , , d] = doc.slideOrder as [string, string, string, string];
    const branched = { ...doc, flow: connect(doc.flow, a, d) };
    const next = cmd.moveSlide(branched, d, 0);
    expect(next.slideOrder[0]).toBe(d);
    expect(next.flow).toBe(branched.flow);
  });
  it("terminates on loops", () => {
    const doc = withSlides(2);
    const [a, b] = doc.slideOrder as [string, string];
    const flow = { ...doc.flow, edges: [...doc.flow.edges, { id: "loop", from: b, to: a, isDefault: true, allowLoop: false, transition: DEFAULT_TRANSITION }] };
    expect(defaultRoute(flow)).toEqual([a, b]);
  });
});

describe("nodes", () => {
  const abcd = () => withNodes(...["a", "b", "c", "d"].map((n, i) => createShape(n, "rectangle", rect(i * 150))));
  const idsOf = (d: PlanaDocument, wanted: string) =>
    (d.slides[firstSlide(d)]?.nodes ?? []).filter((n) => wanted.includes(n.name)).map((n) => n.id);

  it.each([
    ["front", "ab", "cdab"], ["back", "cd", "cdab"], ["forward", "ab", "cabd"], ["backward", "cd", "acdb"], ["forward", "cd", "abcd"],
  ] as const)("restacks %s %s", (move, picked, expected) => {
    const doc = abcd();
    expect(names(cmd.restack(doc, firstSlide(doc), idsOf(doc, picked), move))).toBe(expected);
  });

  it("keeps the reference when nothing changes", () => {
    const doc = abcd();
    expect(cmd.updateNodes(doc, firstSlide(doc), idsOf(doc, "a"), (n) => n)).toBe(doc);
    expect(cmd.restack(doc, firstSlide(doc), idsOf(doc, "d"), "front")).toBe(doc);
  });

  it("aligns a single node to the slide and several to each other", () => {
    const doc = abcd();
    const s = firstSlide(doc);
    const one = cmd.alignNodes(doc, s, idsOf(doc, "a"), "center").slides[s]?.nodes[0];
    expect(one?.x).toBe(910);
    const two = cmd.alignNodes(doc, s, idsOf(doc, "bc"), "left").slides[s]?.nodes;
    expect(two?.map((n) => n.x)).toEqual([0, 150, 150, 450]);
  });

  it("distributes with equal gaps", () => {
    const doc = withNodes(createShape("a", "rectangle", rect(0)), createShape("b", "rectangle", rect(110)), createShape("c", "rectangle", rect(400)));
    const s = firstSlide(doc);
    expect(cmd.distributeNodes(doc, s, idsOf(doc, "abc"), "x").slides[s]?.nodes[1]?.x).toBe(200);
  });

  it("hits the topmost pickable node and respects the shape", () => {
    const below = createShape("below", "rectangle", rect(0));
    const circle = createShape("circle", "ellipse", rect(0));
    const locked = { ...createShape("locked", "rectangle", rect(0)), locked: true };
    const doc = withNodes(below, circle, locked);
    const slide = doc.slides[firstSlide(doc)];
    if (!slide) throw new Error("no slide");
    expect(hitTest(slide, { x: 50, y: 50 })?.name).toBe("circle");
    expect(hitTest(slide, { x: 3, y: 3 })?.name).toBe("below");
    expect(hitTest(slide, { x: 500, y: 500 })).toBeNull();
    expect(nodesInRect(slide, rect(90, 90, 50, 50)).map((n) => n.name)).toEqual(["below", "circle"]);
  });
});

describe("history", () => {
  it("undoes, redoes and drops the redo branch on new changes", () => {
    let h = commit(commit(createHistory(0), "one", 1), "two", 2);
    h = undo(h);
    expect(h.present).toBe(1);
    expect(redo(h).present).toBe(2);
    h = commit(h, "three", 3);
    expect(h.future).toEqual([]);
    expect(undo(undo(undo(h))).present).toBe(0);
  });
  it("merges continuous input until sealed", () => {
    let h = commit(commit(createHistory(0), "x", 1, "k"), "x", 2, "k");
    expect(h.past).toHaveLength(1);
    h = commit(seal(h), "x", 3, "k");
    expect(h.past).toHaveLength(2);
    expect(undo(h).present).toBe(2);
  });
  it("is bounded", () => {
    let h = createHistory(0);
    for (let i = 1; i <= HISTORY_LIMIT + 50; i++) h = commit(h, "", i);
    expect(h.past).toHaveLength(HISTORY_LIMIT);
  });
});

describe("serialization", () => {
  const info: AssetInfo = { id: "a".repeat(64), mime: "image/png", name: "写真.png", byteLength: 3, width: 10, height: 10 };
  const bytes = new Uint8Array([1, 2, 3]);
  const sample = () => {
    let doc = withSlides(2);
    doc = cmd.addAsset(doc, info);
    return cmd.addNodes(doc, firstSlide(doc), [createImage(info, rect(0)), createText("t", "日本語 😀", rect(5))]);
  };

  it("round-trips", () => {
    const doc = sample();
    const restored = deserializeDocument(serializeDocument(doc, () => bytes));
    expect(restored.doc).toEqual(doc);
    expect(restored.assets.get(info.id)).toEqual(bytes);
  });
  it("drops unused assets and refuses to save missing ones", () => {
    const doc = cmd.addAsset(createDocument("t", "s"), info);
    expect([...serializeDocument(doc, () => bytes).keys()].some((k) => k.startsWith("assets/"))).toBe(false);
    expect(() => serializeDocument(sample(), () => undefined)).toThrow(DocumentFormatError);
  });
  it.each([
    ["an unknown schema", "document.json", (v: Record<string, unknown>) => ({ ...v, schemaVersion: "x" })],
    ["an unknown slide in the flow", "flows/main.json", (v: Record<string, unknown>) => ({ ...v, startSlideId: "nope" })],
    ["a slide id with a path", "document.json", (v: Record<string, unknown>) => ({ ...v, slideOrder: ["../../x"] })],
    ["a non-numeric size", "document.json", (v: Record<string, unknown>) => ({ ...v, slideSize: { width: "1", height: 1 } })],
  ])("rejects %s", (_name, path, change) => {
    const files = serializeDocument(sample(), () => bytes);
    const json = JSON.parse(new TextDecoder().decode(files.get(path))) as Record<string, unknown>;
    files.set(path, new TextEncoder().encode(JSON.stringify(change(json))));
    expect(() => deserializeDocument(files)).toThrow(DocumentFormatError);
  });
  it("opens files of version 1 and names newer ones", () => {
    const doc = sample();
    const files = serializeDocument(doc, () => bytes);
    const edit = (path: string, change: (v: Record<string, unknown>) => unknown) =>
      files.set(path, new TextEncoder().encode(JSON.stringify(change(JSON.parse(new TextDecoder().decode(files.get(path))) as Record<string, unknown>))));
    edit("document.json", (v) => ({ ...v, schemaVersion: 1 }));
    edit("flows/main.json", ({ background: _b, ...v }) => ({ ...v, edges: (v.edges as Record<string, unknown>[]).map(({ transition: _t, allowLoop: _a, ...e }) => e) }));
    // Version 1 knew no animations, notes, patterns, groups or effects.
    for (const path of [...files.keys()].filter((p) => p.startsWith("slides/")))
      edit(path, ({ animations: _an, notes: _no, pattern: _pa, ...v }) => ({ ...v, nodes: (v.nodes as Record<string, unknown>[]).map(({ groups: _g, shadow: _s, blur: _bl, blend: _bm, ...n }) => {
        const { background: _b, outline: _o, italic: _i, underline: _u, list: _l, ...style } = (n.style ?? {}) as Record<string, unknown>;
        return n.style ? { ...n, style } : n;
      }) }));
    expect(deserializeDocument(files).doc).toEqual(doc);
    edit("document.json", (v) => ({ ...v, schemaVersion: 99 }));
    expect(() => deserializeDocument(files)).toThrow(NewerSchemaError);
  });
  it("rejects missing files and broken JSON", () => {
    expect(() => deserializeDocument(new Map())).toThrow(DocumentFormatError);
    const files = serializeDocument(sample(), () => bytes);
    files.set("document.json", new TextEncoder().encode("{"));
    expect(() => deserializeDocument(files)).toThrow(DocumentFormatError);
  });
});

it("detects image types from content only", () => {
  expect(sniffImageType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe("image/png");
  expect(sniffImageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
  expect(sniffImageType(new TextEncoder().encode("<html><svg onload=alert(1)></html>"))).toBeNull();
});
