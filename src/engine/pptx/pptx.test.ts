import { describe, expect, it } from "vitest";
import { createAnimation } from "../animation";
import { createChart } from "../chart";
import { parsePath } from "../path";
import { createDocument, createPath, createShape, createSlide, createText, solid } from "../factory";
import { insertSlide } from "../commands";
import { updateEdge } from "../flow";
import { documentMetaSchema, flowSchema, slideSchema, type AssetInfo, type ImageAsset, type NodeAction, type PlanaDocument, type SceneNode } from "../model";
import { createTable } from "../table";
import { readPptx, type PptxInput } from "./read";
import { writePptx, type PptxPicture } from "./write";
import { find, parseXml, walk } from "./xml";

const PICTURE = "a".repeat(64);
const VIDEO = "b".repeat(64);
const image = { id: PICTURE, mime: "image/png", name: "p.png", byteLength: 4, width: 400, height: 200 } as ImageAsset;
const video = { id: VIDEO, mime: "video/mp4", name: "v.mp4", byteLength: 4, width: 640, height: 360, duration: 3000, hasAudio: true } as unknown as AssetInfo;
const picture: PptxPicture = { bytes: new Uint8Array([1, 2, 3, 4]), mime: "image/png", width: 400, height: 200 };
const measure: PptxInput["measure"] = ({ text, style, width }) => {
  const lines = text.split("\n");
  return { width: Math.min(width, Math.max(...lines.map((l) => l.length * style.fontSize))), height: lines.length * style.fontSize * style.lineHeight };
};

const base = { rotation: 0, opacity: 1, visible: true, locked: false, groups: [], part: null, action: null, shadow: null, blur: null, blend: "normal" as const };

export function sample(): PlanaDocument {
  let doc = createDocument("A & B", "One");
  const first = doc.slides[doc.slideOrder[0] ?? ""];
  if (!first) throw new Error("no slide");
  const text = { ...createText("Title", "売上 <2026>\nSecond", { x: 100, y: 80, width: 800, height: 240 }), rotation: 30 };
  text.style = { ...text.style, fontSize: 80, fontWeight: 700, italic: true, color: "#123456", align: "center", lineHeight: 1.5, letterSpacing: 4, list: "bullet" };
  const rounded = { ...createShape("Box", "rectangle", { x: 200, y: 400, width: 300, height: 200 }), cornerRadii: [40, 40, 40, 40] as [number, number, number, number], stroke: { color: "#00FF00", opacity: 0.5, width: 6 }, shadow: { color: "#000000", opacity: 0.4, x: 0, y: 10, blur: 20 }, groups: ["g"] };
  const uneven = { ...createShape("Uneven", "rectangle", { x: 600, y: 400, width: 300, height: 200 }), cornerRadii: [40, 0, 20, 0] as [number, number, number, number], fill: { type: "linear" as const, angle: 45, stops: [{ offset: 0, color: "#FF0000" }, { offset: 1, color: "#0000FF" }], opacity: 1 }, groups: ["g"] };
  const line = { ...createShape("Line", "line", { x: 1000, y: 400, width: 300, height: 24 }), rotation: 45, stroke: { color: "#FF0000", opacity: 1, width: 4 } };
  const photo: SceneNode = { ...base, id: crypto.randomUUID(), name: "Photo", x: 1200, y: 100, width: 200, height: 200, type: "image", assetId: PICTURE, fit: "cover", crop: null, cornerRadii: [0, 0, 0, 0] };
  const film: SceneNode = { ...base, id: crypto.randomUUID(), name: "Film", x: 1500, y: 100, width: 320, height: 180, type: "video", assetId: VIDEO, posterId: PICTURE, fit: "cover", crop: null, cornerRadii: [0, 0, 0, 0], playback: { start: "click", from: 0, to: null, volume: 0.5, muted: false, loop: false } } as unknown as SceneNode;
  const table = createTable("Table", { x: 100, y: 700, width: 600 }, [["a", "b", "c"], ["1", "2", "3"], ["4", "5", "6"]], text.style);
  table.style = { ...table.style, fontSize: 30, align: "left", list: "none" };
  const [, row] = table.cells;
  if (row?.[0] && row[1]) row[0] = { ...row[0], colSpan: 2, fill: "#ABCDEF" };
  const chart = createChart("Chart", "column", { x: 900, y: 650, width: 700, height: 400 }, { categories: ["1月", "2月"], series: [{ name: "東京", values: [3, null] }, { name: "大阪", values: [5, 7] }] }, text.style);
  first.nodes = [text, rounded, uneven, line, photo, film, table, chart];
  first.notes = "Say hello\nand smile";
  first.animations = [createAnimation(text.id, "in", "fade"), { ...createAnimation(rounded.id, "in", "wipe", "with"), direction: "right" }, createAnimation(uneven.id, "out", "appear", "after"), createAnimation(line.id, "emphasis", "pulse")];
  const second = createSlide("Two");
  second.background = solid("#112233");
  second.nodes = (["bar", "line", "area", "pie", "donut"] as const).map((kind) => ({ ...chart, id: crypto.randomUUID(), kind, stacked: kind === "bar", groups: [] }));
  doc = insertSlide({ ...doc, assets: { [PICTURE]: image, [VIDEO]: video } }, second, first.id);
  const edge = doc.flow.edges[0];
  if (edge) doc = { ...doc, flow: updateEdge(doc.flow, edge.id, { transition: { ...edge.transition, type: "push", direction: "up", duration: 700 } }) };
  return doc;
}

function roundTrip(doc: PlanaDocument) {
  const out = writePptx({ doc, pictures: new Map([[PICTURE, picture]]), backgrounds: new Map() });
  const files = new Map(out.files);
  for (const path of out.media.keys()) files.set(path, new Uint8Array(1));
  const assets = new Map([...files.keys()].filter((p) => p.startsWith("ppt/media/")).map((p) => [p, { info: p.includes(VIDEO) ? video : image, poster: null }]));
  return { out, files, result: readPptx({ files, title: "Copy", slideName: (n) => `S${n}`, assets, measure }) };
}

describe("PowerPoint", () => {
  it("keeps free outlines and crops", () => {
    const doc = sample();
    const [slide] = Object.values(doc.slides);
    const photo = slide?.nodes.find((n) => n.type === "image");
    if (!slide || photo?.type !== "image") throw new Error("no picture");
    const path = createPath("Heart", parsePath("M100 100C150 50 250 50 200 200L100 200ZM120 120H140V140Z"), { fill: solid("#FF0000"), stroke: null });
    slide.nodes = [path, { ...photo, crop: { x: 0.1, y: 0.2, width: 0.25, height: 0.5 } }];
    slide.animations = [];
    const { result } = roundTrip(doc);
    const [copy, cropped] = result.doc.slides[result.doc.slideOrder[0] ?? ""]?.nodes ?? [];
    if (copy?.type !== "path" || cropped?.type !== "image") throw new Error("other types");
    expect([copy.x, copy.y, copy.width, copy.height].map(Math.round)).toEqual([path.x, path.y, path.width, path.height].map(Math.round));
    expect(copy.paths.map((p) => [p.closed, p.points.length])).toEqual([[true, 3], [true, 3]]);
    expect(copy.paths[0]?.points[1]?.in?.x).toBeCloseTo(path.paths[0]?.points[1]?.in?.x ?? 0, 3);
    for (const key of ["x", "y", "width", "height"] as const) expect(cropped.crop?.[key]).toBeCloseTo({ x: 0.1, y: 0.2, width: 0.25, height: 0.5 }[key], 3);
    expect(result.losses.size).toBe(0);
  });

  it("writes parts that all belong together", () => {
    const { files } = roundTrip(sample());
    const types = parseXml(new TextDecoder().decode(files.get("[Content_Types].xml")));
    for (const o of types.children.filter((c) => c.name === "Override")) expect(files.has((o.attrs.PartName ?? "").slice(1))).toBe(true);
    for (const [path, bytes] of files) {
      if (!path.endsWith(".rels")) continue;
      const folder = path.replace(/_rels\/[^/]+$/, "");
      for (const { attrs } of parseXml(new TextDecoder().decode(bytes)).children) {
        const parts = `${folder}${attrs.Target}`.split("/").reduce<string[]>((all, p) => (p === ".." ? all.slice(0, -1) : [...all, p]), []);
        expect(files.has(parts.join("/")), `${path} → ${attrs.Target}`).toBe(true);
      }
    }
  });

  it("keeps the look of single letters, and the levels of lists", () => {
    const doc = createDocument("T", "S", { width: 1920, height: 1080 });
    const slide = Object.values(doc.slides)[0];
    if (!slide) throw new Error("no slide");
    const text = createText("t", "大事なこと\n続き\nもう一つ", { x: 100, y: 100, width: 800, height: 200 }, { list: "number" });
    const spans = [{ start: 0, end: 2, style: { fontWeight: 700, color: "#FF0000" } }, { start: 7, end: 8, style: { italic: true, underline: true } }];
    slide.nodes = [{ ...text, spans, levels: [0, 1] }];
    const back = Object.values(roundTrip(doc).result.doc.slides)[0]?.nodes[0];
    expect(back).toMatchObject({ type: "text", text: text.text, spans, levels: [0, 1, 0], style: { list: "number", fontWeight: 400 } });
  });

  it("keeps links", () => {
    const doc = sample();
    const [first, second] = doc.slideOrder.map((id) => doc.slides[id]);
    if (!first || !second) throw new Error("no slides");
    const actions: NodeAction[] = [{ type: "url", url: "https://example.com/?a=1&b=2" }, { type: "slide", slide: second.id }, { type: "go", to: "end" }];
    first.nodes = first.nodes.slice(0, 3).map((n, i) => ({ ...n, action: actions[i] ?? null }));
    first.animations = [];
    const { result } = roundTrip(doc);
    const [a, b] = result.doc.slideOrder;
    expect(result.doc.slides[a ?? ""]?.nodes.map((n) => n.action)).toEqual([actions[0], { type: "slide", slide: b }, actions[2]]);
  });
  it("reads back what it wrote", () => {
    const doc = sample();
    const { result: { doc: copy, losses } } = roundTrip(doc);
    expect(documentMetaSchema.safeParse(copy).success).toBe(true);
    expect(flowSchema.safeParse(copy.flow).success).toBe(true);
    const [a, b] = copy.slideOrder.map((id) => copy.slides[id]);
    if (!a || !b) throw new Error("slides are missing");
    for (const s of [a, b]) expect(slideSchema.safeParse(s).error).toBeUndefined();
    expect(copy.slideSize).toEqual({ width: 1920, height: 1080 });
    const source = doc.slides[doc.slideOrder[0] ?? ""]?.nodes ?? [];
    expect(a.nodes.map((n) => n.type)).toEqual(["text", "shape", "shape", "shape", "image", "video", "table", "chart"]);
    a.nodes.forEach((n, i) => {
      const from = source[i];
      if (!from) throw new Error("too many objects");
      for (const k of ["x", "y", "width", "height", "rotation"] as const) expect(Math.abs(n[k] - from[k]), `${n.name} ${k}`).toBeLessThan(1);
    });
    const [text, box, uneven, line, , film, table, chart] = a.nodes;
    expect(text).toMatchObject({ text: "売上 <2026>\nSecond", style: { fontSize: 80, fontWeight: 700, italic: true, color: "#123456", align: "center", lineHeight: 1.5, letterSpacing: 4, list: "bullet" } });
    expect(box).toMatchObject({ stroke: { color: "#00FF00", opacity: 0.5, width: 6 }, cornerRadii: [40, 40, 40, 40], shadow: { x: 0, y: 10, blur: 20, opacity: 0.4 } });
    expect(box?.groups).toEqual(uneven?.groups);
    expect(box?.groups).toHaveLength(1);
    expect(uneven).toMatchObject({ fill: { type: "linear", angle: 45, stops: [{ offset: 0, color: "#FF0000" }, { offset: 1, color: "#0000FF" }] } });
    expect(line).toMatchObject({ shape: "line", stroke: { color: "#FF0000", width: 4 } });
    expect(film).toMatchObject({ assetId: VIDEO, posterId: PICTURE });
    if (table?.type !== "table") throw new Error("no table");
    expect(table.cells.map((r) => r.map((c) => c.text))).toEqual([["a", "b", "c"], ["1", "", "3"], ["4", "5", "6"]]);
    expect(table.cells[1]?.[0]).toMatchObject({ colSpan: 2, fill: "#ABCDEF" });
    expect(chart).toMatchObject({ kind: "column", categories: ["1月", "2月"], series: [{ name: "東京", values: [3, null] }, { name: "大阪", values: [5, 7] }] });
    expect(b.nodes.map((n) => n.type === "chart" && n.kind)).toEqual(["bar", "line", "area", "pie", "donut"]);
    expect(b.background).toEqual(solid("#112233"));
    expect(a.notes).toBe("Say hello\nand smile");
    expect(copy.flow.edges[0]?.transition).toMatchObject({ type: "push", direction: "up" });
    expect(a.animations.map((x) => [a.nodes.findIndex((n) => n.id === x.nodeId), x.kind, x.preset, x.trigger])).toEqual([[0, "in", "fade", "click"], [1, "in", "wipe", "with"], [2, "out", "appear", "after"]]);
    expect(a.animations[1]?.direction).toBe("right");
    // The uneven corners come back as a drawn shape.
    expect([...losses]).toEqual([["shape", 1]]);
  });

  it("shows only the middle of a picture that covers its frame", () => {
    const slide = parseXml(new TextDecoder().decode(roundTrip(sample()).files.get("ppt/slides/slide1.xml")));
    expect([...walk(slide)].find((n) => n.name === "srcRect")?.attrs).toEqual({ l: "25000", r: "25000" });
  });

  it("tells what is lost", () => {
    const { out } = roundTrip(sample());
    expect([...out.losses]).toEqual([["animation", 1]]);
  });

  it("takes the place, size and colors of placeholders from the master", () => {
    const files = new Map(roundTrip(createDocument("x", "One")).files);
    const put = (path: string, change: (text: string) => string) => files.set(path, new TextEncoder().encode(change(new TextDecoder().decode(files.get(path)))));
    const ph = (id: number, body: string, box = "") => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="T"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr>${box}</p:spPr><p:txBody>${body}</p:txBody></p:sp>`;
    put("ppt/slideMasters/slideMaster1.xml", (t) => t.replace("</p:spTree>", `${ph(5, '<a:bodyPr anchor="b"/><a:p/>', '<a:xfrm><a:off x="635000" y="635000"/><a:ext cx="6350000" cy="1270000"/></a:xfrm>')}</p:spTree>`)
      .replace("<p:titleStyle/>", '<p:titleStyle><a:lvl1pPr algn="r"><a:defRPr sz="4000" b="1"><a:solidFill><a:schemeClr val="accent1"><a:lumMod val="50000"/></a:schemeClr></a:solidFill></a:defRPr></a:lvl1pPr></p:titleStyle>'));
    put("ppt/slides/slide1.xml", (t) => t.replace("</p:spTree>", `${ph(2, "<a:bodyPr/><a:p><a:r><a:t>Hello</a:t></a:r></a:p><a:p><a:r><a:rPr sz=\"2000\"/><a:t>small</a:t></a:r></a:p>")}</p:spTree>`));
    const { doc } = readPptx({ files, title: "x", slideName: String, assets: new Map(), measure });
    const slide = doc.slides[doc.slideOrder[0] ?? ""];
    expect(slide?.name).toBe("Hellosmall");
    const [big, small] = slide?.nodes ?? [];
    expect(big).toMatchObject({ type: "text", text: "Hello", style: { fontSize: 80, fontWeight: 700, align: "right", color: "#250BA4" } });
    expect(small).toMatchObject({ text: "small", style: { fontSize: 40 } });
    expect(big?.groups).toEqual(small?.groups);
    // At the bottom of the frame, above its inset.
    expect((small?.y ?? 0) + (small?.height ?? 0)).toBeCloseTo(300 - 7.2, 1);
  });

  it("reads the dates of a chart as dates", () => {
    const { files } = roundTrip(sample());
    const path = "ppt/charts/chart1.xml";
    const text = new TextDecoder().decode(files.get(path)).replace(/<c:cat>.*?<\/c:cat>/g, '<c:cat><c:numRef><c:numCache><c:formatCode>m/d/yyyy</c:formatCode><c:ptCount val="1"/><c:pt idx="0"><c:v>37261.0</c:v></c:pt></c:numCache></c:numRef></c:cat>');
    files.set(path, new TextEncoder().encode(text));
    const { doc } = readPptx({ files, title: "x", slideName: String, assets: new Map(), measure });
    const chart = doc.slides[doc.slideOrder[0] ?? ""]?.nodes.find((n) => n.type === "chart");
    expect(chart).toMatchObject({ categories: ["2002/1/5", "2"], series: [{ values: [3, null] }, { values: [5, 7] }] });
  });

  it("refuses files that are something else", () => {
    expect(() => readPptx({ files: new Map(), title: "", slideName: String, assets: new Map(), measure })).toThrow("not a presentation");
  });
});

describe("XML", () => {
  it("reads names, attributes and text", () => {
    const root = parseXml(`<?xml version="1.0"?><!-- c --><a:x r:id='1' v="a&gt;b > &#x3042;"><b/><b>t&amp;<![CDATA[<u>]]></b></a:x>`);
    expect(root.attrs).toEqual({ "r:id": "1", v: "a>b > あ" });
    expect(root.children.map((c) => c.text)).toEqual(["", "t&<u>"]);
    expect(find(root, "c", "d")).toBeNull();
  });
  it("refuses entities, broken files and endless nesting", () => {
    expect(() => parseXml('<!DOCTYPE x [<!ENTITY a "b">]><x>&a;</x>')).toThrow("Document types");
    for (const text of ["<a><b></a>", "<a", "<a>", "", "text"]) expect(() => parseXml(text)).toThrow();
    expect(() => parseXml("<a>".repeat(1000))).toThrow("deeply");
  });
  it("reads attributes without spaces between them", () => {
    expect(parseXml(`<a b="1"c = '2' d x="y=z" e=''/>`).attrs).toEqual({ b: "1", c: "2", x: "y=z", e: "" });
  });
  it("is not slowed down by long names without a value", () => {
    const start = performance.now();
    for (const filler of ["a", "a ", " ", "=", "a="]) parseXml(`<x ${filler.repeat(1_000_000)}/>`);
    // Trying every letter as a beginning would take minutes.
    expect(performance.now() - start).toBeLessThan(4000);
  });
});
