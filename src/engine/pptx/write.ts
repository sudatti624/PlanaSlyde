/** Writes PowerPoint files. Objects stay objects, so that they can be edited there. */
import { styledRuns } from "../richText";
import { JUMPS } from "./package";
import { boundsOf, unionBounds, type Frame } from "../geometry";
import { isMediaNode } from "../media";
import type { Animation, FlowEdge, ImageMime, PlanaDocument, SceneNode, Shadow, Slide, Stroke, Paint, TableNode, TextNode, TextStyle } from "../model";
import { EXTENSIONS, type Files } from "../serialize";
import { strokeWidthOf, tracePath } from "../path";
import { placePicture, type Crop } from "../picture";
import { cellFill, cellStyle, ownerOf } from "../table";
import { NATURAL_LINE } from "./readText";
import { R, writeChart, writeWorkbook } from "./writeChart";
import { escapeXml, xml, xmlFile } from "./xml";

export interface PptxPicture { bytes: Uint8Array; mime: ImageMime; width: number; height: number }
export interface PptxOutput {
  files: Files;
  /** Video and audio by their path in the file. The values are the names of the stored files. */
  media: Map<string, string>;
  losses: Map<WriteLoss, number>;
}
export type WriteLoss = "animation" | "media" | "camera" | "effect";

export interface PptxSource {
  doc: PlanaDocument;
  /** Pictures by asset. Office does not know all formats, so they may have been converted. */
  pictures: ReadonlyMap<string, PptxPicture>;
  /** Backgrounds with a pattern, drawn as pictures, by slide. */
  backgrounds: ReadonlyMap<string, PptxPicture>;
}

const P = "http://schemas.openxmlformats.org/presentationml/2006/main";
const A = "http://schemas.openxmlformats.org/drawingml/2006/main";
const P14 = "http://schemas.microsoft.com/office/powerpoint/2010/main";
const REL = "http://schemas.openxmlformats.org/package/2006/relationships";
const NAMESPACES = { "xmlns:a": A, "xmlns:r": R, "xmlns:p": P };
const TYPE = "application/vnd.openxmlformats-officedocument";
/** The app brings its own font, which other programs do not know. */
const APP_FONT = "Yu Gothic";
const PLAYABLE = new Set(["video/mp4", "audio/mpeg", "audio/wav", "audio/mp4"]);

export const writePptx = (source: PptxSource): PptxOutput => new Writer(source).write();

const fontOf = (name: string) => (name === "sans" ? APP_FONT : name);

class Relations {
  private readonly list: { type: string; target: string; external: boolean }[] = [];
  add(type: string, target: string, external = false): string {
    const known = this.list.findIndex((r) => r.type === type && r.target === target);
    return `rId${known >= 0 ? known + 1 : this.list.push({ type, target, external })}`;
  }
  file = () => xmlFile(xml("Relationships", { xmlns: REL }, ...this.list.map((r, i) => xml("Relationship", { Id: `rId${i + 1}`, Type: r.type.includes(":") ? r.type : `${R}/${r.type}`, Target: r.target, TargetMode: r.external ? "External" : null }))));
}

class Writer {
  private readonly doc: PlanaDocument;
  private readonly files: Files = new Map();
  private readonly media = new Map<string, string>();
  private readonly losses = new Map<WriteLoss, number>();
  private readonly overrides: [string, string][] = [];
  /** EMU for one pixel. */
  private readonly unit: number;
  private rels = new Relations();
  private nextId = 2;
  private charts = 0;
  private ids = new Map<string, number>();

  constructor(private readonly source: PptxSource) {
    this.doc = source.doc;
    const { width, height } = this.doc.slideSize;
    // Half a point for a pixel, within the sizes that are allowed.
    this.unit = Math.min(Math.max(6350, 914_400 / Math.min(width, height)), 51_206_400 / Math.max(width, height));
  }

  private emu = (pixels: number) => Math.round(pixels * this.unit);
  /** Hundredths of a point. */
  private points = (pixels: number) => Math.round((pixels * this.unit) / 127);

  private lose(what: WriteLoss): void {
    this.losses.set(what, (this.losses.get(what) ?? 0) + 1);
  }

  private part(path: string, type: string, root: string): void {
    this.files.set(path, xmlFile(root));
    this.overrides.push([`/${path}`, type]);
  }

  write(): PptxOutput {
    const { doc } = this;
    const slides = doc.slideOrder.flatMap((id) => doc.slides[id] ?? []);
    const noted = slides.some((s) => s.notes);
    const root = new Relations();
    const master = root.add("slideMaster", "slideMasters/slideMaster1.xml");
    const ids = slides.map((_, i) => root.add("slide", `slides/slide${i + 1}.xml`));
    const notesMaster = noted ? root.add("notesMaster", "notesMasters/notesMaster1.xml") : null;
    root.add("theme", "theme/theme1.xml");
    this.part("ppt/presentation.xml", `${TYPE}.presentationml.presentation.main+xml`, xml("p:presentation", { ...NAMESPACES },
      xml("p:sldMasterIdLst", {}, xml("p:sldMasterId", { id: 2_147_483_648, "r:id": master })),
      notesMaster && xml("p:notesMasterIdLst", {}, xml("p:notesMasterId", { "r:id": notesMaster })),
      xml("p:sldIdLst", {}, ...ids.map((id, i) => xml("p:sldId", { id: 256 + i, "r:id": id }))),
      xml("p:sldSz", { cx: this.emu(doc.slideSize.width), cy: this.emu(doc.slideSize.height) }), xml("p:notesSz", { cx: 6_858_000, cy: 9_144_000 })));
    this.files.set("ppt/_rels/presentation.xml.rels", root.file());
    this.frameParts(noted);
    slides.forEach((s, i) => this.slide(s, i + 1, slides[i - 1] ?? null));

    const base = new Relations();
    base.add("officeDocument", "ppt/presentation.xml");
    base.add("http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties", "docProps/core.xml");
    this.files.set("_rels/.rels", base.file());
    this.part("docProps/core.xml", "application/vnd.openxmlformats-package.core-properties+xml", xml("cp:coreProperties", {
      "xmlns:cp": "http://schemas.openxmlformats.org/package/2006/metadata/core-properties", "xmlns:dc": "http://purl.org/dc/elements/1.1/",
    }, xml("dc:title", {}, escapeXml(doc.title))));
    const extensions = new Map([["rels", "application/vnd.openxmlformats-package.relationships+xml"], ["xml", "application/xml"], ["xlsx", `${TYPE}.spreadsheetml.sheet`],
      ["png", "image/png"], ["jpg", "image/jpeg"], ["gif", "image/gif"], ["mp4", "video/mp4"], ["mp3", "audio/mpeg"], ["wav", "audio/wav"], ["m4a", "audio/mp4"]]);
    const types = xmlFile(xml("Types", { xmlns: "http://schemas.openxmlformats.org/package/2006/content-types" },
      ...[...extensions].map(([e, t]) => xml("Default", { Extension: e, ContentType: t })), ...this.overrides.map(([p, t]) => xml("Override", { PartName: p, ContentType: t }))));
    // The types come first in the archive.
    return { files: new Map([["[Content_Types].xml", types], ...this.files]), media: this.media, losses: this.losses };
  }

  /** Master, layout and themes, which are empty on purpose: every object is on its slide. */
  private frameParts(noted: boolean): void {
    const map = xml("p:clrMap", { bg1: "lt1", tx1: "dk1", bg2: "lt2", tx2: "dk2", accent1: "accent1", accent2: "accent2", accent3: "accent3", accent4: "accent4", accent5: "accent5", accent6: "accent6", hlink: "hlink", folHlink: "folHlink" });
    const empty = xml("p:cSld", {}, xml("p:bg", {}, xml("p:bgPr", {}, '<a:solidFill><a:schemeClr val="bg1"/></a:solidFill><a:effectLst/>')), xml("p:spTree", {}, TREE));
    const theme = (n: number) => this.part(`ppt/theme/theme${n}.xml`, `${TYPE}.theme+xml`, THEME);
    theme(1);
    this.part("ppt/slideMasters/slideMaster1.xml", `${TYPE}.presentationml.slideMaster+xml`, xml("p:sldMaster", { ...NAMESPACES }, empty, map, xml("p:sldLayoutIdLst", {}, xml("p:sldLayoutId", { id: 2_147_483_649, "r:id": "rId1" })), "<p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles>"));
    const master = new Relations();
    master.add("slideLayout", "../slideLayouts/slideLayout1.xml");
    master.add("theme", "../theme/theme1.xml");
    this.files.set("ppt/slideMasters/_rels/slideMaster1.xml.rels", master.file());
    this.part("ppt/slideLayouts/slideLayout1.xml", `${TYPE}.presentationml.slideLayout+xml`, xml("p:sldLayout", { ...NAMESPACES, type: "blank", preserve: 1 }, xml("p:cSld", { name: "Blank" }, xml("p:spTree", {}, TREE)), OVERRIDE));
    const layout = new Relations();
    layout.add("slideMaster", "../slideMasters/slideMaster1.xml");
    this.files.set("ppt/slideLayouts/_rels/slideLayout1.xml.rels", layout.file());
    if (!noted) return;
    theme(2);
    this.part("ppt/notesMasters/notesMaster1.xml", `${TYPE}.presentationml.notesMaster+xml`, xml("p:notesMaster", { ...NAMESPACES }, xml("p:cSld", {}, xml("p:spTree", {}, TREE,
      xml("p:sp", {}, '<p:nvSpPr><p:cNvPr id="2" name="Slide Image"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg" idx="2"/></p:nvPr></p:nvSpPr>', '<p:spPr><a:xfrm><a:off x="685800" y="1143000"/><a:ext cx="5486400" cy="3086100"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>'),
      xml("p:sp", {}, '<p:nvSpPr><p:cNvPr id="3" name="Notes"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" sz="quarter" idx="3"/></p:nvPr></p:nvSpPr>', '<p:spPr><a:xfrm><a:off x="685800" y="4400550"/><a:ext cx="5486400" cy="3600450"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>', "<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr/></a:p></p:txBody>"))), map));
    const rels = new Relations();
    rels.add("theme", "../theme/theme2.xml");
    this.files.set("ppt/notesMasters/_rels/notesMaster1.xml.rels", rels.file());
  }

  private slide(slide: Slide, number: number, previous: Slide | null): void {
    this.rels = new Relations();
    this.nextId = 2;
    this.ids = new Map();
    this.rels.add("slideLayout", "../slideLayouts/slideLayout1.xml");
    const drawn = this.source.backgrounds.get(slide.id);
    const background = drawn ? xml("a:blipFill", { dpi: 0, rotWithShape: 1 }, xml("a:blip", { "r:embed": this.picture(`background-${number}`, drawn) }), "<a:srcRect/><a:stretch><a:fillRect/></a:stretch>") : this.paint(slide.background, 1);
    const objects = this.objects(slide.nodes, 0);
    const edges = this.doc.flow.edges;
    const edge = edges.find((e) => e.to === slide.id && e.from === previous?.id) ?? edges.find((e) => e.to === slide.id);
    const root = xml("p:sld", { ...NAMESPACES }, xml("p:cSld", { name: slide.name || null }, xml("p:bg", {}, xml("p:bgPr", {}, background, "<a:effectLst/>")), xml("p:spTree", {}, TREE, objects)), OVERRIDE, previous && edge ? this.transition(edge) : null, this.timing(slide));
    if (slide.notes) {
      const path = `notesSlides/notesSlide${number}.xml`;
      this.rels.add("notesSlide", `../${path}`);
      const lines = slide.notes.split("\n").map((t) => xml("a:p", {}, t !== "" && run(t, "<a:rPr lang=\"ja-JP\"/>")));
      this.part(`ppt/${path}`, `${TYPE}.presentationml.notesSlide+xml`, xml("p:notes", { ...NAMESPACES }, xml("p:cSld", {}, xml("p:spTree", {}, TREE,
        '<p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide Image"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp>',
        xml("p:sp", {}, '<p:nvSpPr><p:cNvPr id="3" name="Notes"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/>', xml("p:txBody", {}, "<a:bodyPr/><a:lstStyle/>", ...lines)))), OVERRIDE));
      const rels = new Relations();
      rels.add("notesMaster", "../notesMasters/notesMaster1.xml");
      rels.add("slide", `../slides/slide${number}.xml`);
      this.files.set(`ppt/notesSlides/_rels/notesSlide${number}.xml.rels`, rels.file());
    }
    this.part(`ppt/slides/slide${number}.xml`, `${TYPE}.presentationml.slide+xml`, root);
    this.files.set(`ppt/slides/_rels/slide${number}.xml.rels`, this.rels.file());
  }

  private transition({ transition: { type, duration, direction } }: FlowEdge): string | null {
    if (type === "none") return null;
    if (type === "camera" || type === "zoom" || type === "morph") this.lose("camera");
    const dir = { left: "l", right: "r", up: "u", down: "d" }[direction];
    const effect = type === "push" || type === "wipe" ? xml(`p:${type}`, { dir }) : "<p:fade/>";
    return xml("p:transition", { spd: duration > 850 ? "slow" : duration > 600 ? "med" : "fast" }, effect);
  }

  /** Neighbours of the same group become a group. */
  private objects(nodes: readonly SceneNode[], depth: number): string {
    let out = "";
    for (let i = 0; i < nodes.length; ) {
      const node = nodes[i] as SceneNode;
      const group = node.groups[depth];
      let end = i + 1;
      while (group !== undefined && nodes[end]?.groups[depth] === group) end++;
      const members = nodes.slice(i, end);
      const area = members.length > 1 ? unionBounds(members.map(boundsOf)) : null;
      if (area) {
        const id = this.nextId++;
        const inner = this.objects(members, depth + 1);
        const box = this.box({ ...area, rotation: 0 }, "a:xfrm", true);
        out += xml("p:grpSp", {}, xml("p:nvGrpSpPr", {}, xml("p:cNvPr", { id, name: `Group ${id}` }), "<p:cNvGrpSpPr/><p:nvPr/>"), xml("p:grpSpPr", {}, box), inner);
      } else if (members.length > 1) out += this.objects(members, depth + 1);
      else out += this.object(node);
      i = end;
    }
    return out;
  }

  private box(f: Frame, name = "a:xfrm", children = false): string {
    const [x, y, cx, cy] = [f.x, f.y, f.width, f.height].map(this.emu);
    const turn = ((Math.round(f.rotation * 60_000) % 21_600_000) + 21_600_000) % 21_600_000;
    return xml(name, { rot: turn || null }, xml("a:off", { x: x ?? 0, y: y ?? 0 }), xml("a:ext", { cx: cx ?? 0, cy: cy ?? 0 }), children && xml("a:chOff", { x: x ?? 0, y: y ?? 0 }), children && xml("a:chExt", { cx: cx ?? 0, cy: cy ?? 0 }));
  }

  private click(action: SceneNode["action"]): string | null {
    if (!action) return null;
    if (action.type === "toggle") {
      this.lose("animation");
      return null;
    }
    if (action.type === "url") return xml("a:hlinkClick", { "r:id": this.rels.add("hyperlink", action.url, true) });
    if (action.type === "go") return xml("a:hlinkClick", { "r:id": "", action: `ppaction://hlinkshowjump?jump=${JUMPS[action.to]}` });
    const number = this.doc.slideOrder.indexOf(action.slide) + 1;
    return number > 0 ? xml("a:hlinkClick", { "r:id": this.rels.add("slide", `slide${number}.xml`), action: "ppaction://hlinksldjump" }) : null;
  }

  private object(n: SceneNode): string {
    const id = this.nextId++;
    this.ids.set(n.id, id);
    if (n.blur || n.blend !== "normal") this.lose("effect");
    const click = this.click(n.action);
    const about = (extra: string | null = click) => xml("p:cNvPr", { id, name: n.name || `Object ${id}`, hidden: n.visible ? null : 1 }, extra);
    switch (n.type) {
      case "text":
        return this.text(n, about());
      case "shape": {
        if (n.shape === "line")
          return xml("p:cxnSp", {}, xml("p:nvCxnSpPr", {}, about(), "<p:cNvCxnSpPr/><p:nvPr/>"), xml("p:spPr", {}, this.box({ ...n, y: n.y + n.height / 2, height: 0 }), '<a:prstGeom prst="line"><a:avLst/></a:prstGeom>', this.line(n.stroke, n.opacity), this.shadow(n.shadow)));
        const preset = { ellipse: "ellipse", triangle: "triangle", diamond: "diamond", star: "star5", rectangle: "rect" }[n.shape];
        const geometry = n.shape === "rectangle" ? this.corners(n, n.cornerRadii) : xml("a:prstGeom", { prst: preset }, "<a:avLst/>");
        return xml("p:sp", {}, xml("p:nvSpPr", {}, about(), "<p:cNvSpPr/><p:nvPr/>"), xml("p:spPr", {}, this.box(n), geometry, n.fill ? this.paint(n.fill, n.opacity) : "<a:noFill/>", this.line(n.stroke, n.opacity), this.shadow(n.shadow)),
          '<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="ja-JP"/></a:p></p:txBody>');
      }
      case "path": {
        const [w, h] = [Math.max(1, this.emu(n.width)), Math.max(1, this.emu(n.height))];
        let data = "";
        const point = (x: number, y: number) => xml("a:pt", { x: Math.round(x * w), y: Math.round(y * h) });
        tracePath({
          moveTo: (x, y) => (data += xml("a:moveTo", {}, point(x, y))), lineTo: (x, y) => (data += xml("a:lnTo", {}, point(x, y))),
          bezierCurveTo: (bx, by, cx, cy, x, y) => (data += xml("a:cubicBezTo", {}, point(bx, by), point(cx, cy), point(x, y))), closePath: () => (data += "<a:close/>"),
        }, n.paths);
        const geometry = xml("a:custGeom", {}, '<a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/>', xml("a:pathLst", {}, xml("a:path", { w, h, fill: n.fill ? null : "none" }, data)));
        const line = this.line(n.stroke && { ...n.stroke, width: Math.min(500, strokeWidthOf(n)) }, n.opacity);
        return xml("p:sp", {}, xml("p:nvSpPr", {}, about(), "<p:cNvSpPr/><p:nvPr/>"), xml("p:spPr", {}, this.box(n), geometry, n.fill ? this.paint(n.fill, n.opacity) : "<a:noFill/>", line, this.shadow(n.shadow)),
          '<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="ja-JP"/></a:p></p:txBody>');
      }
      case "image":
        return this.image(n, n.assetId, about(), "<p:nvPr/>");
      case "video":
      case "audio": {
        const info = this.doc.assets[n.assetId];
        const poster = n.type === "video" ? n.posterId : null;
        if (!info || !PLAYABLE.has(info.mime)) {
          this.lose("media");
          return n.type === "video" && poster ? this.image(n, poster, about(), "<p:nvPr/>") : "";
        }
        const stored = `${info.id}.${EXTENSIONS[info.mime]}`;
        this.media.set(`ppt/media/${stored}`, stored);
        const linked = this.rels.add(n.type, `../media/${stored}`);
        const embedded = this.rels.add("http://schemas.microsoft.com/office/2007/relationships/media", `../media/${stored}`);
        const media = xml("p:nvPr", {}, xml(`a:${n.type}File`, { "r:link": linked }), xml("p:extLst", {}, xml("p:ext", { uri: "{DAA4B4D4-6D71-4841-9C94-3DE7FCFB9230}" }, xml("p14:media", { "xmlns:p14": P14, "r:embed": embedded }))));
        return this.image({ ...n, fit: n.type === "video" ? n.fit : "fill", crop: n.type === "video" ? n.crop : null, cornerRadii: n.type === "video" ? n.cornerRadii : [0, 0, 0, 0] }, poster, about('<a:hlinkClick r:id="" action="ppaction://media"/>'), media);
      }
      case "table":
        return this.table(n, about());
      case "chart": {
        const number = ++this.charts;
        const path = `ppt/charts/chart${number}.xml`;
        this.part(path, `${TYPE}.drawingml.chart+xml`, writeChart(n, this.unit / 127, fontOf(n.style.fontFamily)));
        const book = `Microsoft_Excel_Sheet${number}.xlsx`;
        this.files.set(`ppt/embeddings/${book}`, writeWorkbook(n));
        const rels = new Relations();
        rels.add("package", `../embeddings/${book}`);
        this.files.set(`ppt/charts/_rels/chart${number}.xml.rels`, rels.file());
        const C = "http://schemas.openxmlformats.org/drawingml/2006/chart";
        return this.graphic(n, about(), xml("a:graphicData", { uri: C }, xml("c:chart", { "xmlns:c": C, "r:id": this.rels.add("chart", `../charts/chart${number}.xml`) })));
      }
    }
  }

  private graphic = (n: Frame, about: string, data: string) =>
    xml("p:graphicFrame", {}, xml("p:nvGraphicFramePr", {}, about, "<p:cNvGraphicFramePr/><p:nvPr/>"), this.box({ ...n, rotation: 0 }, "p:xfrm"), xml("a:graphic", {}, data));

  private color = (color: string, opacity: number) => xml("a:srgbClr", { val: color.slice(1).toUpperCase() }, opacity < 1 && xml("a:alpha", { val: Math.round(opacity * 100_000) }));

  private paint(p: Paint, opacity: number): string {
    if (p.type === "solid") return xml("a:solidFill", {}, this.color(p.color, p.opacity * opacity));
    const angle = ((Math.round(p.angle * 60_000) % 21_600_000) + 21_600_000) % 21_600_000;
    return xml("a:gradFill", { rotWithShape: 1 }, xml("a:gsLst", {}, ...[...p.stops].sort((a, b) => a.offset - b.offset).map((s) => xml("a:gs", { pos: Math.round(s.offset * 100_000) }, this.color(s.color, p.opacity * opacity)))), xml("a:lin", { ang: angle, scaled: 0 }));
  }

  private line = (s: Stroke | null, opacity: number, name = "a:ln") =>
    s && s.width > 0 ? xml(name, { w: Math.min(20_116_800, this.emu(s.width)) }, xml("a:solidFill", {}, this.color(s.color, s.opacity * opacity))) : xml(name, {}, "<a:noFill/>");

  private shadow(s: Shadow | null): string | null {
    if (!s) return null;
    const angle = Math.round(((Math.atan2(s.y, s.x) * 180) / Math.PI) * 60_000);
    return xml("a:effectLst", {}, xml("a:outerShdw", { blurRad: this.emu(s.blur), dist: this.emu(Math.hypot(s.x, s.y)), dir: (angle + 21_600_000) % 21_600_000, algn: "ctr", rotWithShape: 0 }, this.color(s.color, s.opacity)));
  }

  private corners(f: Frame, radii: readonly [number, number, number, number]): string {
    const most = Math.min(f.width, f.height) / 2;
    const [a, b, c, d] = radii.map((r) => Math.min(r, most)) as [number, number, number, number];
    if (Math.max(a, b, c, d) <= 0) return '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>';
    if (a === b && b === c && c === d) return xml("a:prstGeom", { prst: "roundRect" }, xml("a:avLst", {}, xml("a:gd", { name: "adj", fmla: `val ${Math.round((a / (most * 2)) * 100_000)}` })));
    const { emu } = this;
    const [w, h] = [emu(f.width), emu(f.height)];
    const point = (x: number, y: number) => xml("a:pt", { x: Math.round(x), y: Math.round(y) });
    const to = (x: number, y: number) => xml("a:lnTo", {}, point(x, y));
    const arc = (r: number, start: number) => (r > 0 ? xml("a:arcTo", { wR: emu(r), hR: emu(r), stAng: start, swAng: 5_400_000 }) : "");
    return xml("a:custGeom", {}, "<a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/>", '<a:rect l="0" t="0" r="r" b="b"/>', xml("a:pathLst", {}, xml("a:path", { w, h },
      xml("a:moveTo", {}, point(0, emu(a))), arc(a, 10_800_000), to(w - emu(b), 0), arc(b, 16_200_000), to(w, h - emu(c)), arc(c, 0), to(emu(d), h), arc(d, 5_400_000), "<a:close/>")));
  }

  private picture(name: string, p: PptxPicture): string {
    const path = `media/${name}.${EXTENSIONS[p.mime]}`;
    this.files.set(`ppt/${path}`, p.bytes);
    return this.rels.add("image", `../${path}`);
  }

  private image(n: Extract<SceneNode, { fit: string }> | (Frame & { fit: "cover" | "contain" | "fill"; crop: Crop | null; cornerRadii: [number, number, number, number]; opacity: number; shadow: Shadow | null }), assetId: string | null, about: string, more: string): string {
    const p = assetId ? this.source.pictures.get(assetId) : undefined;
    let frame: Frame = n;
    let crop = "";
    if (p && n.width > 0 && n.height > 0) {
      const { source, target } = placePicture(p, n);
      frame = { x: n.x + target.x, y: n.y + target.y, width: target.width, height: target.height, rotation: n.rotation };
      const cut = (part: number) => Math.round(part * 100_000) || null;
      const [l, t] = [cut(source.x / p.width), cut(source.y / p.height)];
      const [r, b] = [cut(1 - (source.x + source.width) / p.width), cut(1 - (source.y + source.height) / p.height)];
      if (l || t || r || b) crop = xml("a:srcRect", { l, t, r, b });
    }
    const blip = p && assetId ? xml("a:blip", { "r:embed": this.picture(assetId, p) }, n.opacity < 1 && xml("a:alphaModFix", { amt: Math.round(n.opacity * 100_000) })) : "";
    return xml("p:pic", {}, xml("p:nvPicPr", {}, about, '<p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr>', more), xml("p:blipFill", {}, blip, crop, "<a:stretch><a:fillRect/></a:stretch>"),
      xml("p:spPr", {}, this.box(frame), this.corners(frame, n.cornerRadii), !p && xml("a:solidFill", {}, this.color("color" in n && typeof n.color === "string" ? n.color : "#8068F5", n.opacity)), this.shadow(n.shadow)));
  }

  private runStyle(s: TextStyle, opacity: number, name: string): string {
    const typeface = fontOf(s.fontFamily);
    const b = s.background;
    return xml(name, {
      lang: "ja-JP", altLang: "en-US", sz: Math.min(400_000, Math.max(100, this.points(s.fontSize))), b: s.fontWeight >= 600 ? 1 : 0, i: s.italic ? 1 : 0, u: s.underline ? "sng" : "none", spc: this.points(s.letterSpacing) || null,
    }, s.outline && s.outline.width > 0 && this.line({ ...s.outline, opacity: 1 }, opacity), xml("a:solidFill", {}, this.color(s.color, opacity)),
      b?.fit === "lines" && xml("a:highlight", {}, this.color(b.color, b.opacity)), xml("a:latin", { typeface }), xml("a:ea", { typeface }));
  }

  private paragraphs({ text, style: s, spans, levels }: Pick<TextNode, "text" | "style" | "spans" | "levels">, opacity: number): string {
    const step = s.list === "none" ? null : this.emu(s.fontSize * (s.list === "number" ? 1.4 : 1.1));
    const counts: number[] = [];
    let at = 0;
    return text.split("\n").map((line, i) => {
      const start = at;
      at += line.length + 1;
      const level = s.list === "none" ? 0 : (levels[i] ?? 0);
      const listed = s.list !== "none" && line !== "";
      if (listed) {
        counts.length = Math.min(counts.length, level + 1);
        counts[level] = (counts[level] ?? 0) + 1;
      }
      const count = counts[level] ?? 1;
      const bullet = !listed ? s.list !== "none" && "<a:buNone/>" : s.list === "number" ? xml("a:buAutoNum", { type: ["arabicPeriod", "alphaLcPeriod", "romanLcPeriod"][level % 3] ?? null, startAt: count > 1 ? count : null }) : `<a:buFont typeface="Arial"/><a:buChar char="${level % 2 === 0 ? "•" : "–"}"/>`;
      const style = xml("a:pPr", { marL: step && step * (level + 1), lvl: level || null, indent: step && listed ? -step : null, algn: { left: "l", center: "ctr", right: "r" }[s.align] },
        xml("a:lnSpc", {}, xml("a:spcPct", { val: Math.round((s.lineHeight / NATURAL_LINE) * 100_000) })), '<a:spcBef><a:spcPts val="0"/></a:spcBef>', bullet);
      return xml("a:p", {}, style, line !== "" ? styledRuns({ style: s, spans }, start, start + line.length).map((r) => run(text.slice(r.start, r.end), this.runStyle(r.style, opacity, "a:rPr"))).join("") : null, line === "" && this.runStyle(s, opacity, "a:endParaRPr"));
    }).join("");
  }

  private text(n: TextNode, about: string): string {
    const b = n.style.background?.fit === "box" ? n.style.background : null;
    const pad = b?.padding ?? 0;
    const frame = { ...n, x: n.x - pad, y: n.y - pad, width: n.width + pad * 2, height: n.height + pad * 2 };
    const inset = this.emu(pad);
    return xml("p:sp", {}, xml("p:nvSpPr", {}, about, '<p:cNvSpPr txBox="1"/><p:nvPr/>'),
      xml("p:spPr", {}, this.box(frame), this.corners(frame, b ? [b.radius, b.radius, b.radius, b.radius] : [0, 0, 0, 0]), b ? xml("a:solidFill", {}, this.color(b.color, b.opacity * n.opacity)) : "<a:noFill/>", b && this.shadow(n.shadow)),
      xml("p:txBody", {}, xml("a:bodyPr", { wrap: "square", lIns: inset, tIns: inset, rIns: inset, bIns: inset, rtlCol: 0, anchor: "t" }, "<a:noAutofit/>"), "<a:lstStyle/>", this.paragraphs(n, n.opacity)));
  }

  private table(n: TableNode, about: string): string {
    const border = (name: string) => this.line(n.border, n.opacity, name);
    const rows = n.rows.map((row, r) => xml("a:tr", { h: this.emu(row.height) }, ...n.columns.map((_, c) => {
      const cell = n.cells[r]?.[c];
      const owner = ownerOf(n, { row: r, column: c });
      const covered = owner.row !== r || owner.column !== c;
      const fill = cellFill(n, owner);
      const anchor = { top: "t", middle: "ctr", bottom: "b" }[cell?.valign ?? n.valign];
      const pad = this.emu(n.padding);
      const span = (v: number | undefined) => (v && v > 1 ? v : null);
      return xml("a:tc", { rowSpan: covered ? null : span(cell?.rowSpan), gridSpan: covered ? null : span(cell?.colSpan), hMerge: owner.column < c ? 1 : null, vMerge: owner.row < r ? 1 : null },
        xml("a:txBody", {}, "<a:bodyPr/><a:lstStyle/>", this.paragraphs({ text: covered ? "" : (cell?.text ?? ""), style: cellStyle(n, owner), spans: [], levels: [] }, n.opacity)),
        xml("a:tcPr", { marL: pad, marR: pad, marT: pad, marB: pad, anchor }, border("a:lnL"), border("a:lnR"), border("a:lnT"), border("a:lnB"), fill ? xml("a:solidFill", {}, this.color(fill, n.opacity)) : "<a:noFill/>"));
    })));
    return this.graphic(n, about, xml("a:graphicData", { uri: "http://schemas.openxmlformats.org/drawingml/2006/table" }, xml("a:tbl", {}, xml("a:tblPr", { firstRow: n.header.row ? 1 : null, firstCol: n.header.column ? 1 : null, bandRow: n.stripe ? 1 : null }), xml("a:tblGrid", {}, ...n.columns.map((w) => xml("a:gridCol", { w: this.emu(w) }))), ...rows)));
  }

  // Animations

  private timing(slide: Slide): string | null {
    let id = 1;
    const target = (spid: number) => xml("p:tgtEl", {}, xml("p:spTgt", { spid }));
    const from = (delay: number | "indefinite") => xml("p:stCondLst", {}, xml("p:cond", { delay }));
    const root = id++;
    const effects = slide.animations.flatMap((a) => {
      const spid = this.ids.get(a.nodeId);
      if (spid === undefined) return [];
      if (a.kind === "emphasis" || !/^(appear|fade|wipe)$/.test(a.preset)) this.lose("animation");
      return a.kind === "emphasis" ? [] : [{ a, spid }];
    });
    let main = "";
    if (effects.length > 0) {
      const sequence = id++;
      // Clicks contain moments, and moments contain the effects that begin together.
      const clicks: { a: Animation; spid: number }[][][] = [];
      for (const e of effects) {
        const click = clicks.at(-1);
        if (e.a.trigger === "click" || !click) clicks.push([[e]]);
        else if (e.a.trigger === "after") click.push([e]);
        else click.at(-1)?.push(e);
      }
      const body = clicks.map((moments, first) => {
        const outer = id++;
        let start = 0;
        const parts = moments.map((list) => {
          const inner = id++;
          const at = start;
          start += Math.max(...list.map(({ a }) => a.delay + a.duration));
          return xml("p:par", {}, xml("p:cTn", { id: inner, fill: "hold" }, from(at), xml("p:childTnLst", {}, ...list.map(({ a, spid }) => {
            const own = id++;
            const leaves = a.kind === "out";
            const preset = a.preset === "appear" ? { presetID: 1, presetSubtype: 0 } : a.preset === "wipe" ? { presetID: 22, presetSubtype: { right: 8, left: 2, down: 1, up: 4 }[a.direction] } : { presetID: 10, presetSubtype: 0 };
            const filter = a.preset === "wipe" ? `wipe(${{ right: "left", left: "right", down: "up", up: "down" }[a.direction]})` : "fade";
            const duration = a.preset === "appear" ? 1 : Math.max(1, Math.round(a.duration));
            const show = xml("p:set", {}, xml("p:cBhvr", {}, xml("p:cTn", { id: id++, dur: 1, fill: "hold" }, from(leaves ? duration - 1 : 0)), target(spid), "<p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst>"), xml("p:to", {}, xml("p:strVal", { val: leaves ? "hidden" : "visible" })));
            const move = a.preset === "appear" ? "" : xml("p:animEffect", { transition: leaves ? "out" : "in", filter }, xml("p:cBhvr", {}, xml("p:cTn", { id: id++, dur: duration }), target(spid)));
            const trigger = a.trigger === "after" ? "afterEffect" : a.trigger === "with" ? "withEffect" : "clickEffect";
            return xml("p:par", {}, xml("p:cTn", { id: own, presetID: preset.presetID, presetClass: leaves ? "exit" : "entr", presetSubtype: preset.presetSubtype, fill: "hold", nodeType: trigger }, from(Math.round(a.delay)), xml("p:childTnLst", {}, ...(leaves ? [move, show] : [show, move]))));
          }))));
        });
        // What does not wait for a click begins with the slide.
        const automatic = first === 0 && moments[0]?.[0]?.a.trigger !== "click";
        const begin = automatic ? xml("p:stCondLst", {}, xml("p:cond", { delay: "indefinite" }), xml("p:cond", { evt: "onBegin", delay: 0 }, xml("p:tn", { val: sequence }))) : from("indefinite");
        return xml("p:par", {}, xml("p:cTn", { id: outer, fill: "hold" }, begin, xml("p:childTnLst", {}, ...parts)));
      });
      const step = (name: string, evt: string) => xml(`p:${name}CondLst`, {}, xml("p:cond", { evt, delay: 0 }, "<p:tgtEl><p:sldTgt/></p:tgtEl>"));
      main = xml("p:seq", { concurrent: 1, nextAc: "seek" }, xml("p:cTn", { id: sequence, dur: "indefinite", nodeType: "mainSeq" }, xml("p:childTnLst", {}, ...body)), step("prev", "onPrev"), step("next", "onNext"));
    }
    // Without these, a click would not play anything.
    const players = slide.nodes.filter(isMediaNode).flatMap((n) => {
      const spid = this.ids.get(n.id);
      if (spid === undefined || !PLAYABLE.has(this.doc.assets[n.assetId]?.mime ?? "")) return [];
      return xml(`p:${n.type}`, {}, xml("p:cMediaNode", { vol: Math.round(n.playback.volume * 100_000) }, xml("p:cTn", { id: id++, fill: "hold", display: 0, repeatCount: n.playback.loop ? "indefinite" : null }, from("indefinite")), target(spid)));
    });
    if (!main && players.length === 0) return null;
    return xml("p:timing", {}, xml("p:tnLst", {}, xml("p:par", {}, xml("p:cTn", { id: root, dur: "indefinite", restart: "never", nodeType: "tmRoot" }, xml("p:childTnLst", {}, main, ...players)))));
  }
}

const run = (text: string, style: string) => xml("a:r", {}, style, `<a:t>${escapeXml(text)}</a:t>`);

const OVERRIDE = "<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>";
const TREE = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';

const scheme = [["dk1", "202020"], ["lt1", "FFFFFF"], ["dk2", "3A3450"], ["lt2", "EDE8FB"], ["accent1", "8068F5"], ["accent2", "EB6834"], ["accent3", "1BAF7A"], ["accent4", "EDA100"], ["accent5", "2A78D6"], ["accent6", "E87BA4"], ["hlink", "2A78D6"], ["folHlink", "8068F5"]];
const own = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
const three = (part: string) => part.repeat(3);
const THEME = xml("a:theme", { "xmlns:a": A, name: "PlanaSlyde" }, xml("a:themeElements", {},
  xml("a:clrScheme", { name: "PlanaSlyde" }, ...scheme.map(([name, val]) => xml(`a:${name}`, {}, xml("a:srgbClr", { val: val ?? "" })))),
  xml("a:fontScheme", { name: "PlanaSlyde" }, ...["major", "minor"].map((k) => xml(`a:${k}Font`, {}, xml("a:latin", { typeface: APP_FONT }), xml("a:ea", { typeface: APP_FONT }), '<a:cs typeface=""/>'))),
  xml("a:fmtScheme", { name: "PlanaSlyde" }, xml("a:fillStyleLst", {}, three(own)), xml("a:lnStyleLst", {}, three(`<a:ln w="9525">${own}</a:ln>`)), xml("a:effectStyleLst", {}, three("<a:effectStyle><a:effectLst/></a:effectStyle>")), xml("a:bgFillStyleLst", {}, three(own)))));
