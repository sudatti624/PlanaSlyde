/**
 * Reads PowerPoint files. Everything becomes ordinary objects. What has no counterpart here
 * is replaced by something close or left out, and counted, so that the user can be told.
 */
import { createAnimation } from "../animation";
import { CHART_COLORS } from "../chart";
import { createPath, createShape, createSlide, createText, solid } from "../factory";
import { connect, updateEdge } from "../flow";
import { centerOf, clamp, normalizeDegrees, rotatePoint, toDegrees, type Frame } from "../geometry";
import { createId } from "../id";
import { DEFAULT_PLAYBACK, isImageAsset, isMediaAsset } from "../media";
import { closeLoop, mapPath, polygonPath } from "../path";
import { readAddress } from "../links";
import { MIN_CROP } from "../picture";
import {
  DEFAULT_TRANSITION, GO_TARGETS, LIMITS, SCHEMA_VERSION,
  type Animation, type AssetInfo, type ChartNode, type Flow, type ImageAsset, type ImageNode, type NodeAction, type PlanaDocument, type SceneNode, type ShapeKind, type Slide, type Stroke, type TableCell, type TableNode, type Transition, type SubPath } from "../model";
import type { Files } from "../serialize";
import { EMPTY_CELL, fitTable, ownersOf } from "../table";
import { JUMPS, OfficeFormatError, Package } from "./package";
import { placeBlocks, readText, type MeasureText, type TextContext } from "./readText";
import { colorIn, fillElement, paintOf, readTheme, shadowOf, strokeOf, type Palette } from "./style";
import { all, find, flag, num, walk, type XmlNode } from "./xml";

/** What could not be taken over as it is. */
export const LOSSES = ["shape", "picture", "crop", "chart", "diagram", "media", "vertical"] as const;
export type Loss = (typeof LOSSES)[number];

export interface PptxInput {
  files: Files;
  title: string;
  slideName: (number: number) => string;
  /** Pictures, video and audio of the file that could be loaded, by their path. */
  assets: ReadonlyMap<string, { info: AssetInfo; poster: ImageAsset | null }>;
  measure: MeasureText;
}
export interface PptxResult { doc: PlanaDocument; losses: Map<Loss, number> }

export const mediaPartsOf = (files: Files): string[] => [...files.keys()].filter((p) => /^ppt\/media\/[^/]+$/.test(p));

type Place = (frame: Frame) => Frame;
interface Sheet { path: string; root: XmlNode; palette: Palette; layout: { path: string; root: XmlNode } | null; master: { path: string; root: XmlNode } | null }
interface Made { nodes: SceneNode[]; /** Ids of the file, for the animations. */ ids: Map<string, string[]> }

const SHAPES: Record<string, ShapeKind> = {
  rect: "rectangle", roundRect: "rectangle", snip1Rect: "rectangle", snip2SameRect: "rectangle", round1Rect: "rectangle", round2SameRect: "rectangle", round2DiagRect: "rectangle",
  flowChartProcess: "rectangle", flowChartAlternateProcess: "rectangle", ellipse: "ellipse", flowChartConnector: "ellipse", triangle: "triangle", flowChartExtract: "triangle", diamond: "diamond", flowChartDecision: "diamond", star5: "star",
  line: "line", straightConnector1: "line",
};
const EXACT = new Set(["rect", "roundRect", "ellipse", "triangle", "diamond", "star5", "line", "straightConnector1", "flowChartProcess", "flowChartConnector", "flowChartDecision"]);

export function readPptx(input: PptxInput): PptxResult {
  return new Reader(input).read();
}

const deep = (node: XmlNode | null, name: string): XmlNode | null => {
  for (const c of node?.children ?? []) {
    const found = c.name === name ? c : deep(c, name);
    if (found) return found;
  }
  return null;
};

class Reader {
  private readonly pack: Package;
  private readonly losses = new Map<Loss, number>();
  private readonly used = new Map<string, AssetInfo>();
  private scale = 1;
  private size = { width: 1920, height: 1080 };
  private defaults: XmlNode | null = null;

  constructor(private readonly input: PptxInput) {
    this.pack = new Package(input.files);
  }

  read(): PptxResult {
    const path = this.pack.related("", "officeDocument") ?? "ppt/presentation.xml";
    const root = this.pack.part(path);
    if (root?.name !== "presentation") throw new OfficeFormatError("This is not a presentation");
    const ids = new Map<string, string>();
    const cx = Math.max(1, num(find(root, "sldSz"), "cx", 9_144_000));
    const cy = Math.max(1, num(find(root, "sldSz"), "cy", 6_858_000));
    // The longer side gets the usual number of pixels.
    this.scale = 1920 / Math.max(cx, cy);
    const side = (emu: number) => clamp(Math.round(emu * this.scale), LIMITS.slideSize.min, LIMITS.slideSize.max);
    this.size = { width: side(cx), height: side(cy) };
    this.defaults = find(root, "defaultTextStyle");

    const slides: { slide: Slide; hidden: boolean; transition: Transition }[] = [];
    for (const { attrs } of all(find(root, "sldIdLst"), "sldId").slice(0, LIMITS.slides)) {
      const target = this.pack.target(path, attrs["r:id"]);
      const node = this.pack.part(target);
      if (!target || !node) continue;
      const slide = this.slide(target, node, slides.length + 1);
      ids.set(target, slide.id);
      slides.push({ slide, hidden: flag(node, "show") === false, transition: this.transition(node) });
    }
    const [first] = slides;
    if (!first) throw new OfficeFormatError("There are no slides");
    for (const { slide } of slides)
      slide.nodes = slide.nodes.map((n) => {
        if (n.action?.type !== "slide") return n;
        const target = ids.get(n.action.slide);
        return { ...n, action: target ? { type: "slide", slide: target } : null };
      });
    let flow: Flow = { background: "#EDE8FB", startSlideId: null, positions: {}, edges: [] };
    let previous: string | null = null;
    slides.forEach(({ slide, hidden, transition }, i) => {
      flow = { ...flow, positions: { ...flow.positions, [slide.id]: { x: i * (this.size.width + 240), y: 0 } } };
      if (hidden) return;
      if (previous) {
        flow = connect(flow, previous, slide.id);
        const edge = flow.edges.at(-1);
        if (edge) flow = updateEdge(flow, edge.id, { transition });
      } else flow = { ...flow, startSlideId: slide.id };
      previous = slide.id;
    });
    flow = { ...flow, startSlideId: flow.startSlideId ?? first.slide.id };
    return {
      doc: {
        schemaVersion: SCHEMA_VERSION, id: createId(), title: this.input.title.slice(0, 500), createdAt: new Date().toISOString(), slideSize: this.size,
        masters: [], components: {}, slideOrder: slides.map((s) => s.slide.id), slides: Object.fromEntries(slides.map((s) => [s.slide.id, s.slide])), flow, assets: Object.fromEntries(this.used),
      },
      losses: this.losses,
    };
  }

  private click(link: XmlNode | null, sheet: Sheet): NodeAction | null {
    if (!link) return null;
    const { action = "", "r:id": id } = link.attrs;
    const jump = /^ppaction:\/\/hlinkshowjump\?jump=(\w+)$/.exec(action)?.[1];
    if (jump) {
      const to = GO_TARGETS.find((x) => JUMPS[x] === jump);
      return to ? { type: "go", to } : null;
    }
    const relation = id ? this.pack.relationsOf(sheet.path).get(id) : undefined;
    // The slides do not have their ids yet.
    if (action === "ppaction://hlinksldjump") return relation && !relation.external ? { type: "slide", slide: relation.target } : null;
    const url = action === "" && relation?.external ? readAddress(relation.target) : null;
    return url ? { type: "url", url } : null;
  }

  private lose(what: Loss): void {
    this.losses.set(what, (this.losses.get(what) ?? 0) + 1);
  }

  private sheet(path: string, root: XmlNode): Sheet {
    const part = (p: string | null) => {
      const node = this.pack.part(p);
      return p && node ? { path: p, root: node } : null;
    };
    const layout = part(this.pack.related(path, "slideLayout"));
    const master = part(this.pack.related(layout?.path ?? null, "slideMaster"));
    const theme = readTheme(this.pack.part(this.pack.related(master?.path ?? path, "theme")));
    const map = { bg1: "lt1", tx1: "dk1", bg2: "lt2", tx2: "dk2", ...find(master?.root, "clrMap")?.attrs };
    const change = find(root, "clrMapOvr", "overrideClrMapping") ?? find(layout?.root, "clrMapOvr", "overrideClrMapping");
    return { path, root, layout, master, palette: { theme, map: change ? { ...map, ...change.attrs } : map } };
  }

  private slide(path: string, root: XmlNode, number: number): Slide {
    const sheet = this.sheet(path, root);
    const slide = createSlide(this.input.slideName(number));
    const behind: SceneNode[] = [];
    for (const from of [sheet, sheet.layout, sheet.master]) {
      const bg = from && find(from.root, "cSld", "bg");
      if (!bg) continue;
      const fill = fillElement(find(bg, "bgPr"));
      const paint = paintOf(fill, sheet.palette);
      const color = colorIn(find(bg, "bgRef"), sheet.palette);
      if (fill?.name === "blipFill") {
        const picture = this.picture(fill, from.path, { x: 0, y: 0, ...this.size, rotation: 0 }, slide.name);
        if (picture) behind.push({ ...picture, locked: true });
      } else if (paint) slide.background = paint;
      else if (color) slide.background = solid(color.color, color.opacity);
      break;
    }
    // Decorations of the master and the layout. Texts there are only hints.
    const shows = flag(root, "showMasterSp") !== false;
    const layers = shows ? [flag(sheet.layout?.root, "showMasterSp") === false ? null : sheet.master, sheet.layout] : [];
    for (const from of layers) if (from) behind.push(...this.tree(find(from.root, "cSld", "spTree"), { ...sheet, path: from.path }, false).nodes.map((n) => ({ ...n, locked: true })));

    const own = this.tree(find(root, "cSld", "spTree"), sheet, true);
    slide.nodes = [...behind, ...own.nodes].slice(0, LIMITS.nodesPerSlide);
    const title = this.titleOf(root);
    if (title) slide.name = title.slice(0, 100);
    slide.notes = this.notes(path);
    const known = new Set(slide.nodes.map((n) => n.id));
    slide.animations = this.animations(root, own.ids).filter((a) => known.has(a.nodeId)).slice(0, LIMITS.animationsPerSlide);
    return slide;
  }

  private titleOf(root: XmlNode): string {
    const title = all(find(root, "cSld", "spTree"), "sp").find((s) => /^(title|ctrTitle)$/.test(find(s, "nvSpPr", "nvPr", "ph")?.attrs.type ?? ""));
    const body = find(title, "txBody");
    return body ? [...walk(body)].filter((n) => n.name === "t").map((n) => n.text).join("").trim() : "";
  }

  private notes(path: string): string {
    const root = this.pack.part(this.pack.related(path, "notesSlide"));
    const shape = all(find(root, "cSld", "spTree"), "sp").find((s) => find(s, "nvSpPr", "nvPr", "ph")?.attrs.type === "body");
    return all(find(shape, "txBody"), "p").map((p) => p.children.map((r) => (r.name === "br" ? "\n" : (find(r, "t")?.text ?? ""))).join("")).join("\n").trim().slice(0, LIMITS.notesLength);
  }

  private frame(xfrm: XmlNode | null, place: Place): Frame | null {
    const off = find(xfrm, "off");
    const ext = find(xfrm, "ext");
    if (!off || !ext) return null;
    const s = this.scale;
    return place({ x: num(off, "x", 0) * s, y: num(off, "y", 0) * s, width: num(ext, "cx", 0) * s, height: num(ext, "cy", 0) * s, rotation: num(xfrm, "rot", 0) / 60_000 });
  }

  /** Objects of a tree. Placeholders count only on slides, elsewhere they are empty. */
  private tree(tree: XmlNode | null, sheet: Sheet, placeholders: boolean, place: Place = (f) => f, groups: string[] = []): Made {
    const made: Made = { nodes: [], ids: new Map() };
    for (let element of tree?.children ?? []) {
      if (element.name === "AlternateContent") {
        // The newer form is known here only for some objects. The other one is mostly a picture.
        const choice = find(element, "Choice")?.children[0];
        element = (choice && /^(sp|pic|cxnSp|grpSp)$/.test(choice.name) ? choice : find(element, "Fallback")?.children[0]) ?? element;
      }
      const info = element.children.find((c) => c.name.startsWith("nv"));
      const properties = find(info, "cNvPr");
      const name = (properties?.attrs.name ?? "").slice(0, 500);
      if (!placeholders && find(info, "nvPr", "ph")) continue;
      let nodes: SceneNode[] = [];
      if (element.name === "grpSp") {
        const xfrm = find(element, "grpSpPr", "xfrm");
        const outer = this.frame(xfrm, (f) => f);
        const inner = find(xfrm, "chOff") && find(xfrm, "chExt");
        const group = groups.length < 8 ? [...groups, createId()] : groups;
        const child = this.tree(element, sheet, placeholders, outer && inner ? this.groupPlace(xfrm, outer, place) : place, group);
        nodes = child.nodes;
        for (const [id, list] of child.ids) made.ids.set(id, list);
      } else if (element.name === "sp" || element.name === "cxnSp") nodes = this.shape(element, sheet, place, name);
      else if (element.name === "pic") nodes = this.pic(element, sheet, place, name);
      else if (element.name === "graphicFrame") nodes = this.graphic(element, sheet, place, name);
      if (element.name !== "grpSp") {
        // The parts of one object stay together.
        const own = nodes.length > 1 && groups.length < 8 ? [...groups, createId()] : groups;
        nodes = nodes.map((n) => ({ ...n, groups: own }));
      }
      const action = element.name === "grpSp" ? null : this.click(find(properties, "hlinkClick") ?? deep(find(element, "txBody"), "hlinkClick"), sheet);
      if (action) nodes = nodes.map((n) => ({ ...n, action }));
      if (flag(properties, "hidden")) nodes = nodes.map((n) => ({ ...n, visible: false }));
      if (properties?.attrs.id) made.ids.set(properties.attrs.id, nodes.map((n) => n.id));
      made.nodes.push(...nodes);
    }
    return made;
  }

  private groupPlace(xfrm: XmlNode | null, outer: Frame, place: Place): Place {
    const s = this.scale;
    const [chOff, chExt] = [find(xfrm, "chOff"), find(xfrm, "chExt")];
    const [ox, oy] = [num(chOff, "x", 0) * s, num(chOff, "y", 0) * s];
    const kx = outer.width / (num(chExt, "cx", 0) * s || outer.width || 1);
    const ky = outer.height / (num(chExt, "cy", 0) * s || outer.height || 1);
    return (f) => {
      const inside = { x: outer.x + (f.x - ox) * kx, y: outer.y + (f.y - oy) * ky, width: f.width * kx, height: f.height * ky };
      const center = rotatePoint(centerOf(inside), outer.rotation, centerOf(outer));
      return place({ ...inside, x: center.x - inside.width / 2, y: center.y - inside.height / 2, rotation: f.rotation + outer.rotation });
    };
  }

  /** The same placeholder on the layout and on the master. */
  private inherited(ph: XmlNode | null, sheet: Sheet): XmlNode[] {
    if (!ph) return [];
    const { type = "obj", idx } = ph.attrs;
    const kind = (t: string) => (t === "ctrTitle" ? "title" : /^(subTitle|obj|tbl|chart|pic|media|clipArt|dgm)$/.test(t) ? "body" : t);
    const of = (root: XmlNode | undefined) => all(find(root, "cSld", "spTree"), "sp").flatMap((s) => {
      const p = find(s, "nvSpPr", "nvPr", "ph");
      return p ? [{ s, type: p.attrs.type ?? "obj", idx: p.attrs.idx }] : [];
    });
    const layout = of(sheet.layout?.root);
    const onLayout = layout.find((l) => idx !== undefined && l.idx === idx) ?? layout.find((l) => l.type === type) ?? layout.find((l) => idx === undefined && kind(l.type) === kind(type));
    const onMaster = of(sheet.master?.root).find((m) => kind(m.type) === kind(onLayout?.type ?? type));
    return [onMaster?.s, onLayout?.s].filter((x) => x !== undefined);
  }

  private shape(element: XmlNode, sheet: Sheet, place: Place, name: string): SceneNode[] {
    const { palette } = sheet;
    const ph = find(element, "nvSpPr", "nvPr", "ph");
    const parents = this.inherited(ph, sheet);
    const chain = [...parents, element].map((e) => find(e, "spPr"));
    const last = <T,>(get: (props: XmlNode | null) => T | null | undefined) => chain.reduce<T | null | undefined>((v, p) => { const next = get(p); return next === undefined || next === null ? v : next; }, undefined);
    const xfrm = last((p) => find(p, "xfrm"));
    const frame = this.frame(xfrm ?? null, place);
    if (!frame) return [];
    const props = find(element, "spPr");
    const style = find(element, "style");
    const styled = (kind: string) => {
      const ref = find(style, kind);
      return ref && num(ref, "idx", 0) > 0 ? { index: num(ref, "idx", 1), color: colorIn(ref, palette) } : null;
    };

    const fillFrom = last((p) => fillElement(p));
    const fillStyle = styled("fillRef");
    const paint = fillFrom ? paintOf(fillFrom, palette) : undefined;
    const fill = paint === undefined ? (fillStyle?.color ? solid(fillStyle.color.color, fillStyle.color.opacity) : null) : paint;
    const lineStyle = styled("lnRef");
    const usual: Stroke | null = lineStyle?.color ? { ...lineStyle.color, width: (palette.theme.lines[lineStyle.index - 1] ?? 9525) * this.scale } : null;
    const lineFrom = last((p) => find(p, "ln"));
    const own = strokeOf(lineFrom ?? null, palette, this.scale, usual);
    const stroke = own === undefined ? usual : own;

    const nodes: SceneNode[] = [];
    const geometry = last((p) => find(p, "prstGeom") ?? find(p, "custGeom"));
    const preset = geometry?.name === "custGeom" ? "custom" : (geometry?.attrs.prst ?? "rect");
    const kind = element.name === "cxnSp" ? (SHAPES[preset] ?? "line") : (SHAPES[preset] ?? "rectangle");
    const picture = fillFrom?.name === "blipFill" ? this.picture(fillFrom, sheet.path, frame, name) : null;
    if (picture) nodes.push(picture);
    const free = preset === "custom" ? freeform(geometry ?? null) : null;
    if (free) {
      const flip = (v: number, on: boolean | null) => (on ? 1 - v : v);
      const paths = mapPath(free.paths, (p) => ({ x: flip(p.x, flag(xfrm, "flipH")), y: flip(p.y, flag(xfrm, "flipV")) }));
      if ((free.filled && fill) || (stroke && stroke.width > 0))
        nodes.push({ ...createPath(name, [polygonPath([{ x: 0, y: 0 }, { x: 1, y: 1 }])]), ...frame, rotation: normalizeDegrees(frame.rotation), paths, fill: free.filled ? fill : null, stroke, shadow: shadowOf(props, palette, this.scale) });
    } else if (kind === "line" ? stroke : fill || (stroke && stroke.width > 0)) {
      if (!EXACT.has(preset)) this.lose("shape");
      const shape = createShape(name, kind, kind === "line" ? lineFrame(frame) : frame);
      const radius = kind === "rectangle" && /round|Alternate/.test(preset) ? (clamp(num(this.adjustment(geometry ?? null), "value", 16_667), 0, 50_000) / 100_000) * Math.min(frame.width, frame.height) : 0;
      nodes.push({
        ...shape, rotation: normalizeDegrees(kind === "line" ? frame.rotation + lineAngle(frame, xfrm ?? null) : frame.rotation + (flag(xfrm, "flipV") && kind === "triangle" ? 180 : 0)),
        fill: kind === "line" ? null : fill, stroke, shadow: shadowOf(props, palette, this.scale), cornerRadii: [radius, radius, radius, radius],
      });
    }
    const body = find(element, "txBody");
    if (body) nodes.push(...this.text(body, ph, parents, sheet, frame, name, colorIn(find(style, "fontRef"), palette)?.color ?? null));
    return nodes;
  }

  private adjustment(geometry: XmlNode | null): XmlNode | null {
    const text = find(geometry, "avLst", "gd")?.attrs.fmla;
    return text?.startsWith("val ") ? { name: "gd", attrs: { value: text.slice(4) }, children: [], text: "" } : null;
  }

  private text(body: XmlNode, ph: XmlNode | null, parents: XmlNode[], sheet: Sheet, frame: Frame, name: string, color: string | null): SceneNode[] {
    const context: TextContext = { palette: sheet.palette, scale: this.scale };
    const type = ph?.attrs.type ?? "obj";
    const master = find(sheet.master?.root, "txStyles", !ph || /^(dt|ftr|sldNum)$/.test(type) ? "otherStyle" : /itle$/.test(type) && type !== "subTitle" ? "titleStyle" : "bodyStyle");
    const bodies = [...parents.map((p) => find(p, "txBody")), body];
    // Attributes that the shape does not set come from the layout and the master.
    const properties = bodies.map((b) => find(b, "bodyPr"));
    const merged: XmlNode = {
      ...body,
      children: [{ name: "bodyPr", attrs: Object.assign({}, ...properties.map((p) => p?.attrs)) as Record<string, string>, children: properties.at(-1)?.children ?? [], text: "" }, ...body.children.filter((c) => c.name !== "bodyPr")],
    };
    const read = readText(merged, [this.defaults, master, ...parents.map((p) => find(p, "txBody", "lstStyle"))], context, color);
    if (read.blocks.every((b) => b.text.trim() === "")) return [];
    if (!read.upright) this.lose("vertical");
    const center = centerOf(frame);
    return placeBlocks(read, frame, this.input.measure).map((b) => {
      // Every box turns around its own middle, which moves with the shape.
      const middle = rotatePoint(centerOf(b), frame.rotation, center);
      return { ...createText(name, b.text, { x: middle.x - b.width / 2, y: middle.y - b.height / 2, width: b.width, height: b.height }), style: b.style, spans: b.spans, levels: b.levels, rotation: normalizeDegrees(frame.rotation) };
    });
  }

  private asset(path: string, id: string | undefined) {
    const target = this.pack.target(path, id);
    return target ? this.input.assets.get(target) : undefined;
  }

  private picture(fill: XmlNode | null, path: string, frame: Frame, name: string): ImageNode | null {
    const blip = find(fill, "blip");
    const found = this.asset(path, blip?.attrs["r:embed"]);
    if (!found || !isImageAsset(found.info)) {
      this.lose("picture");
      return null;
    }
    const source = find(fill, "srcRect");
    const [l, t, r, b] = ["l", "t", "r", "b"].map((side) => num(source, side, 0)) as [number, number, number, number];
    // Negative values leave a margin around the picture, which is not a crop.
    if (Math.min(l, t, r, b) < -500) this.lose("crop");
    const sides = [l, t, r, b].map((v) => clamp(v / 100_000, 0, 1)) as [number, number, number, number];
    const cut = { x: sides[0], y: sides[1], width: 1 - sides[0] - sides[2], height: 1 - sides[1] - sides[3] };
    const crop = Math.max(...sides) > 0.0001 && cut.width >= MIN_CROP && cut.height >= MIN_CROP ? cut : null;
    this.used.set(found.info.id, found.info);
    const opacity = clamp(num(find(blip, "alphaModFix"), "amt", 100_000) / 100_000, 0, 1);
    return {
      id: createId(), name, ...frame, rotation: normalizeDegrees(frame.rotation), opacity, visible: true, locked: false, groups: [], part: null, action: null, shadow: null, blur: null, blend: "normal",
      type: "image", assetId: found.info.id, fit: "fill", crop, cornerRadii: [0, 0, 0, 0],
    };
  }

  private pic(element: XmlNode, sheet: Sheet, place: Place, name: string): SceneNode[] {
    const props = find(element, "spPr");
    const parents = this.inherited(find(element, "nvPicPr", "nvPr", "ph"), sheet);
    const frame = this.frame([...parents, element].reduce<XmlNode | null>((v, e) => find(e, "spPr", "xfrm") ?? v, null), place);
    if (!frame) return [];
    const picture = this.picture(find(element, "blipFill"), sheet.path, frame, name);
    const geometry = find(props, "prstGeom");
    const radius = geometry?.attrs.prst === "roundRect" ? (clamp(num(this.adjustment(geometry), "value", 16_667), 0, 50_000) / 100_000) * Math.min(frame.width, frame.height) : geometry?.attrs.prst === "ellipse" ? Math.min(frame.width, frame.height) / 2 : 0;
    const cornerRadii: ImageNode["cornerRadii"] = [radius, radius, radius, radius];
    const shadow = shadowOf(props, sheet.palette, this.scale);

    const extra = find(element, "nvPicPr", "nvPr");
    if (extra && [...walk(extra)].some((n) => /^(videoFile|audioFile|media)$/.test(n.name))) {
      const embedded = [...walk(extra)].find((n) => n.name === "media")?.attrs["r:embed"];
      const linked = extra.children.find((n) => /^(videoFile|audioFile)$/.test(n.name))?.attrs["r:link"];
      const found = this.asset(sheet.path, embedded) ?? this.asset(sheet.path, linked);
      if (found && isMediaAsset(found.info)) {
        this.used.set(found.info.id, found.info);
        const base = { id: createId(), name, ...frame, rotation: normalizeDegrees(frame.rotation), opacity: 1, visible: true, locked: false, groups: [], part: null, action: null, shadow, blur: null, blend: "normal" as const, assetId: found.info.id, playback: { ...DEFAULT_PLAYBACK, start: "click" as const } };
        if (found.info.mime.startsWith("audio/")) return [{ ...base, type: "audio", color: "#8068F5", across: false, hidden: false }];
        if (!picture && found.poster) this.used.set(found.poster.id, found.poster);
        return [{ ...base, type: "video", posterId: picture?.assetId ?? found.poster?.id ?? null, fit: "cover", crop: picture?.crop ?? null, cornerRadii }];
      }
      this.lose("media");
    }
    if (!picture) return [];
    const stroke = strokeOf(find(props, "ln"), sheet.palette, this.scale, null);
    const nodes: SceneNode[] = [{ ...picture, cornerRadii, shadow }];
    if (stroke) nodes.push({ ...createShape(name, "rectangle", frame), rotation: picture.rotation, fill: null, stroke, cornerRadii });
    return nodes;
  }

  private graphic(element: XmlNode, sheet: Sheet, place: Place, name: string): SceneNode[] {
    const frame = this.frame(find(element, "xfrm"), place);
    const data = find(element, "graphic", "graphicData");
    if (!frame || !data) return [];
    const table = find(data, "tbl");
    if (table) return this.table(table, sheet, frame, name);
    const chart = find(data, "chart");
    if (chart) {
      const node = this.chart(this.pack.part(this.pack.target(sheet.path, chart.attrs["r:id"])), sheet, frame, name);
      if (!node) this.lose("chart");
      return node ? [node] : [];
    }
    // Embedded documents bring a picture of themselves.
    const pic = [...walk(data)].find((n) => n.name === "pic");
    if (pic) return this.pic(pic, sheet, (f) => ({ ...f, ...frame }), name);
    this.lose("diagram");
    return [];
  }

  private table(tbl: XmlNode, sheet: Sheet, frame: Frame, name: string): SceneNode[] {
    const { palette } = sheet;
    const widths = all(find(tbl, "tblGrid"), "gridCol").slice(0, LIMITS.tableColumns).map((c) => Math.max(1, num(c, "w", 0) * this.scale));
    const lines = all(tbl, "tr").slice(0, Math.min(LIMITS.tableRows, Math.floor(LIMITS.tableCells / Math.max(1, widths.length))));
    if (widths.length === 0 || lines.length === 0) return [];
    const context: TextContext = { palette, scale: this.scale };
    const props = find(tbl, "tblPr");
    const accent = palette.theme.colors.get("accent1") ?? "#8068F5";
    const styled = Boolean(find(props, "tableStyleId")?.text) && find(props, "tableStyleId")?.text !== "{2D5ABB26-0587-4C30-8999-92F81FD0307C}";
    const header = { row: flag(props, "firstRow") === true && styled, column: flag(props, "firstCol") === true && styled, fill: accent, color: palette.theme.colors.get(palette.map.bg1 ?? "lt1") ?? "#FFFFFF" };
    const tint = (v: number) => colorIn({ name: "", attrs: {}, text: "", children: [{ name: "srgbClr", attrs: { val: accent.slice(1) }, text: "", children: [{ name: "tint", attrs: { val: String(v) }, text: "", children: [] }] }] }, palette)?.color ?? null;

    let padding: number | null = null;
    const cells = lines.map((tr) => widths.map((_, c): TableCell & { read: ReturnType<typeof readText> | null } => {
      const tc = all(tr, "tc")[c];
      const body = find(tc, "txBody");
      if (!tc || flag(tc, "hMerge") || flag(tc, "vMerge")) return { ...EMPTY_CELL, read: null };
      const cellProps = find(tc, "tcPr");
      const read = body && readText(body, [this.defaults], context, null);
      padding ??= num(cellProps, "marT", 45_720) * this.scale;
      const paint = paintOf(fillElement(cellProps), palette);
      const anchor = cellProps?.attrs.anchor;
      return {
        text: (read?.blocks.map((b) => b.text).join("\n") ?? "").slice(0, LIMITS.cellText), style: {}, read, fill: paint ? (paint.type === "solid" ? paint.color : (paint.stops[0]?.color ?? null)) : null,
        valign: anchor === "ctr" ? "middle" : anchor === "b" ? "bottom" : null,
        rowSpan: clamp(num(tc, "rowSpan", 1), 1, lines.length), colSpan: clamp(num(tc, "gridSpan", 1), 1, widths.length - c),
      };
    }));
    // The most common style belongs to the table, and cells only say what differs.
    const styles = cells.flat().flatMap((c) => c.read?.blocks.filter((b) => b.text).map((b) => b.style) ?? []);
    const counts = new Map<string, number>();
    for (const s of styles) counts.set(JSON.stringify(s), (counts.get(JSON.stringify(s)) ?? 0) + 1);
    const usualKey = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
    const usual = styles.find((s) => JSON.stringify(s) === usualKey) ?? createText("", "", frame).style;
    const heights = lines.map((tr) => Math.max(1, num(tr, "h", 0) * this.scale));
    const node: TableNode = {
      id: createId(), name, ...frame, width: widths.reduce((a, b) => a + b, 0), height: heights.reduce((a, b) => a + b, 0), rotation: 0, opacity: 1, visible: true, locked: false, groups: [], part: null, action: null, shadow: null, blur: null, blend: "normal",
      type: "table", columns: widths, rows: heights.map((h) => ({ min: h, height: h })), style: { ...usual, list: "none" }, padding: Math.min(500, padding ?? 7), valign: "top",
      fill: styled ? tint(20_000) : null, stripe: styled && flag(props, "bandRow") ? tint(40_000) : null,
      border: this.tableBorder(tbl, palette) ?? (styled ? { color: "#FFFFFF", opacity: 1, width: 2 } : { color: "#000000", opacity: 1, width: 1 }), header,
      cells: cells.map((line, r) => line.map(({ read, ...cell }, c) => {
        const style = read?.blocks.find((b) => b.text)?.style;
        if (!style) return cell;
        const inHeader = (header.row && r === 0) || (header.column && c === 0);
        const differs = (["fontFamily", "fontSize", "fontWeight", "italic", "underline", "color", "align", "list"] as const).filter((k) => style[k] !== (k === "list" ? "none" : usual[k]));
        const kept = Object.fromEntries(differs.map((k) => [k, style[k]]));
        return { ...cell, style: inHeader ? { ...kept, ...(kept.color === undefined ? {} : { color: kept.color }) } : kept };
      })),
    };
    if (!ownersOf(node.cells)) node.cells = node.cells.map((line) => line.map((c) => ({ ...c, rowSpan: 1, colSpan: 1 })));
    return [fitTable(node, (t) => this.input.measure(t).height)];
  }

  private tableBorder(tbl: XmlNode, palette: Palette): Stroke | null {
    for (const n of walk(tbl)) if (/^ln[LRTB]$/.test(n.name)) {
      const stroke = strokeOf(n, palette, this.scale, null);
      if (stroke) return stroke;
    }
    return null;
  }

  private chart(root: XmlNode | null, sheet: Sheet, frame: Frame, name: string): ChartNode | null {
    const { palette } = sheet;
    const area = find(root, "chart", "plotArea");
    const plot = area?.children.find((c) => /^(bar|bar3D|line|line3D|area|area3D|pie|pie3D|doughnut|ofPie)Chart$/.test(c.name));
    if (!plot) return null;
    const type = plot.name.replace(/(3D)?Chart$/, "");
    const kind: ChartNode["kind"] = type === "bar" ? (find(plot, "barDir")?.attrs.val === "bar" ? "bar" : "column") : type === "line" || type === "area" ? type : type === "doughnut" ? "donut" : "pie";
    const round = kind === "pie" || kind === "donut";
    const points = (node: XmlNode | null) => {
      const cache = node && [...walk(node)].find((n) => /^(str|num)(Cache|Lit)$/.test(n.name) || n.name === "lvl");
      const dates = /[yd]/i.test(find(cache, "formatCode")?.text.replace(/"[^"]*"|\[[^\]]*\]/g, "") ?? "");
      const list = new Map(all(cache, "pt").map((p) => [num(p, "idx", 0), (dates ? dateOf : String)(find(p, "v")?.text ?? "")]));
      return { list, count: Math.max(num(find(cache, "ptCount"), "val", 0), ...[...list.keys()].map((k) => k + 1)) };
    };
    const series = all(plot, "ser").slice(0, LIMITS.chartSeries).map((s) => ({ node: s, name: points(find(s, "tx")).list.get(0) ?? find(s, "tx", "v")?.text ?? "", categories: points(find(s, "cat")), values: points(find(s, "val")) }));
    const count = Math.min(LIMITS.chartCategories, Math.max(0, ...series.map((s) => Math.max(s.values.count, s.categories.count))));
    if (series.length === 0 || count === 0) return null;
    const color = (props: XmlNode | null, index: number): string => {
      const paint = paintOf(fillElement(props), palette) ?? paintOf(fillElement(find(props, "ln")), palette);
      return (paint?.type === "solid" ? paint.color : paint?.stops[0]?.color) ?? palette.theme.colors.get(`accent${(index % 6) + 1}`) ?? CHART_COLORS[index % CHART_COLORS.length] ?? "#8068F5";
    };
    const [first] = series;
    const colors = round
      ? Array.from({ length: count }, (_, i) => color(find(all(first?.node, "dPt").find((p) => num(find(p, "idx"), "val", -1) === i), "spPr"), i))
      : series.map((s, i) => color(find(s.node, "spPr"), i));
    const place = find(root, "chart", "legend");
    const position = find(place, "legendPos")?.attrs.val ?? "r";
    const axis = area?.children.find((c) => c.name === "valAx");
    const text = [...walk(root as XmlNode)].find((n) => n.name === "txPr" && num(find(n, "p", "pPr", "defRPr"), "sz") !== null);
    const size = num(find(text, "p", "pPr", "defRPr"), "sz", 1800);
    const style = createText("", "", frame).style;
    const end = (which: string) => {
      const value = num(find(axis, "scaling", which), "val");
      return value === null || Math.abs(value) > LIMITS.chartValue ? null : value;
    };
    return {
      id: createId(), name, ...frame, rotation: 0, opacity: 1, visible: true, locked: false, groups: [], part: null, action: null, shadow: null, blur: null, blend: "normal", type: "chart", kind,
      categories: Array.from({ length: count }, (_, i) => (first?.categories.list.get(i) ?? String(i + 1)).slice(0, LIMITS.chartName)),
      series: series.map((s) => ({ name: s.name.slice(0, LIMITS.chartName), values: Array.from({ length: count }, (_, i) => {
        const v = s.values.list.get(i);
        const value = v ? Number(v) : Number.NaN;
        return Number.isFinite(value) ? clamp(value, -LIMITS.chartValue, LIMITS.chartValue) : null;
      }) })),
      colors, stacked: /[sS]tacked$/.test(find(plot, "grouping")?.attrs.val ?? ""), legend: !place ? "none" : position === "t" ? "top" : position === "b" ? "bottom" : "right",
      labels: [...walk(plot)].some((n) => n.name === "dLbls" && (flag(find(n, "showVal"), "val") ?? false)), axis: !round && axis !== undefined && flag(find(axis, "delete"), "val") !== true,
      min: end("min"), max: end("max"),
      style: { fontFamily: "sans", fontSize: clamp((size / 100) * 12_700 * this.scale, 8, 400), fontWeight: 400, italic: false, underline: false, color: palette.theme.colors.get(palette.map.tx1 ?? "dk1") ?? style.color },
    };
  }

  private transition(root: XmlNode): Transition {
    const node = [...root.children].flatMap((c) => (c.name === "AlternateContent" ? [find(c, "Choice", "transition") ?? find(c, "Fallback", "transition")] : [c])).find((c) => c?.name === "transition");
    if (!node) return { ...DEFAULT_TRANSITION, type: "none" };
    const effect = node.children.find((c) => !/^(sndAc|extLst)$/.test(c.name));
    const duration = clamp(num(node, "p14:dur", { slow: 1000, med: 700, fast: 500 }[node.attrs.spd ?? "fast"] ?? 500), 0, 20_000);
    const direction = ({ l: "left", r: "right", u: "up", d: "down" } as const)[effect?.attrs.dir ?? "l"] ?? "left";
    const type = !effect || effect.name === "cut" ? "none" : effect.name === "push" ? "push" : /^(wipe|cover|pull|split|strips|blinds)$/.test(effect.name) ? "wipe" : effect.name === "zoom" ? "zoom" : "fade";
    return { ...DEFAULT_TRANSITION, type, duration, direction };
  }

  private animations(root: XmlNode, ids: ReadonlyMap<string, string[]>): Animation[] {
    const timing = find(root, "timing");
    const main = timing && [...walk(timing)].find((n) => n.name === "cTn" && n.attrs.nodeType === "mainSeq");
    if (!main) return [];
    const result: Animation[] = [];
    const seen = new Set<string>();
    for (const effect of walk(main)) {
      const { presetClass, nodeType = "", presetID = "" } = effect.attrs;
      const kind = ({ entr: "in", exit: "out", emph: "emphasis" } as const)[presetClass ?? ""];
      if (effect.name !== "cTn" || !kind) continue;
      const inside = [...walk(effect)];
      const target = inside.find((n) => n.name === "spTgt")?.attrs.spid ?? "";
      // Paragraphs that appear one by one come together here.
      if (seen.has(`${target} ${kind} ${presetID}`)) continue;
      seen.add(`${target} ${kind} ${presetID}`);
      const preset = kind === "emphasis"
        ? (({ 6: "grow", 8: "turn", 32: "wiggle", 35: "flash" } as const)[presetID] ?? "pulse")
        : (({ 1: "appear", 2: "fly", 22: "wipe", 12: "wipe", 16: "wipe", 18: "wipe", 21: "wipe", 23: "zoom", 53: "zoom", 37: "move", 42: "move", 47: "move", 49: "spin" } as const)[presetID] ?? "fade");
      const side = num(effect, "presetSubtype", 0);
      // The side it comes from, or goes to.
      const toward = side & 8 ? "left" : side & 2 ? "right" : side & 1 ? "up" : side & 4 ? "down" : null;
      const opposite = { left: "right", right: "left", up: "down", down: "up" } as const;
      const duration = Math.max(0, ...inside.filter((n) => n !== effect && n.name === "cTn").map((n) => num(n, "dur", 0)).filter((d) => d > 1));
      const repeat = effect.attrs.repeatCount;
      (ids.get(target) ?? []).forEach((nodeId, i) => {
        const base = createAnimation(nodeId, kind, preset, i > 0 || nodeType.startsWith("with") ? "with" : nodeType.startsWith("after") ? "after" : "click");
        result.push({
          ...base, duration: preset === "appear" ? base.duration : duration > 0 ? clamp(duration, 0, 600_000) : base.duration, delay: clamp(num(find(effect, "stCondLst", "cond"), "delay", 0), 0, 600_000),
          direction: toward ? (kind === "out" ? toward : opposite[toward]) : base.direction,
          repeat: kind !== "emphasis" ? 1 : repeat === "indefinite" ? 0 : clamp(Math.round(num(effect, "repeatCount", 1000) / 1000), 1, 1000),
        });
      });
    }
    return result;
  }
}

/** Days since the end of 1899, as spreadsheets count them. */
function dateOf(serial: string): string {
  const days = Number(serial);
  if (serial === "" || !(days > 0 && days < 3e6)) return serial;
  const date = new Date(Date.UTC(1899, 11, 30) + Math.floor(days) * 86_400_000);
  return `${date.getUTCFullYear()}/${date.getUTCMonth() + 1}/${date.getUTCDate()}`;
}

/** Lines run along the middle of their frame here, and from corner to corner in the file. */
/** Outlines drawn by hand, in parts of the frame. Null when they are calculated by formulas. */
function freeform(geometry: XmlNode | null): { paths: SubPath[]; filled: boolean } | null {
  const paths: SubPath[] = [];
  let filled = false;
  for (const path of all(find(geometry, "pathLst"), "path")) {
    const [w, h] = [num(path, "w", 0), num(path, "h", 0)];
    let points: SubPath["points"] = [];
    const finish = (closed: boolean) => {
      if (points.length > 1) paths.push({ closed, points: closed ? closeLoop(points) : points });
      points = [];
    };
    for (const command of path.children) {
      const at = all(command, "pt").map((p) => ({ x: num(p, "x"), y: num(p, "y") }));
      if (at.some((p) => p.x === null || p.y === null)) return null;
      const [a, b, c] = at.map((p) => ({ x: w > 0 ? (p.x ?? 0) / w : 0, y: h > 0 ? (p.y ?? 0) / h : 0 }));
      const last = points.at(-1);
      if (command.name === "moveTo" && a) {
        finish(false);
        points.push({ ...a, in: null, out: null });
      } else if (command.name === "lnTo" && a && last) points.push({ ...a, in: null, out: null });
      else if (command.name === "cubicBezTo" && a && b && c && last) {
        points[points.length - 1] = { ...last, out: a };
        points.push({ ...c, in: b, out: null });
      } else if (command.name === "quadBezTo" && a && b && last) {
        const toward = (from: { x: number; y: number }) => ({ x: from.x + ((a.x - from.x) * 2) / 3, y: from.y + ((a.y - from.y) * 2) / 3 });
        points[points.length - 1] = { ...last, out: toward(last) };
        points.push({ ...b, in: toward(b), out: null });
      } else if (command.name === "close") finish(true);
      else return null;
    }
    finish(false);
    if (path.attrs.fill !== "none") filled = true;
  }
  const count = paths.reduce((sum, p) => sum + p.points.length, 0);
  const inRange = paths.every((s) => s.points.every((p) => [p, p.in, p.out].every((q) => !q || (Math.abs(q.x) < 1000 && Math.abs(q.y) < 1000))));
  return paths.length > 0 && paths.length <= 2000 && count <= LIMITS.pathPoints && inRange ? { paths, filled } : null;
}

function lineFrame(f: Frame): Frame {
  const length = Math.hypot(f.width, f.height);
  const center = centerOf(f);
  // A height to hold on to.
  const height = 24;
  return { x: center.x - length / 2, y: center.y - height / 2, width: length, height, rotation: f.rotation };
}
const lineAngle = (f: Frame, xfrm: XmlNode | null) => toDegrees(Math.atan2(f.height, f.width)) * (flag(xfrm, "flipH") === true !== (flag(xfrm, "flipV") === true) ? -1 : 1);
