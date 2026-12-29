import { Container, Graphics, Rectangle, Sprite, Text, Texture, type FillGradient, type Filter } from "pixi.js";
import { toRadians } from "@/engine/geometry";
import { partPose, REST, type Pose } from "@/engine/animation";
import type { ChartNode, ImageNode, PathNode, SceneNode, Shadow, ShapeNode, TableNode, TextNode, TextStyle, VideoNode } from "@/engine/model";
import { applyFill, paintPath, roundedRect, shapePath } from "./paint";
import { pictureOf } from "@/engine/media";
import { flatten, localPath, shapeToPath, strokeWidthOf } from "@/engine/path";
import { placePicture } from "@/engine/picture";
import { drawAudio, drawPlayMark } from "./audio";
import { paintChart } from "./chart";
import { effectFilters, glassFilter, MotionFilters } from "./effects";
import { CanvasPath, castShadow, softEdge } from "./shadow";
import { borderAreas, cellAreas, fontFamilies, layoutText, measureLines, paintCells, paintLetters, textBackdrop, textParts, underlines } from "./text";
import type { TextureStore } from "./TextureStore";

const MAX_TEXT_TEXTURE = 4096;

/** Displays one scene node. Redraws only when the node itself has changed. */
export class NodeView {
  readonly container = new Container();
  private node: SceneNode | null = null;
  private gradient: FillGradient | null = null;
  private crop: Texture | null = null;
  private shadow: Texture | null = null;
  private pictures: Texture[] = [];
  private resolution = 1;
  private effects: Filter[] = [];
  private glass: Filter | null = null;
  private wipe: Graphics | null = null;
  private motion: MotionFilters | null = null;
  /** What belongs to the letters of a text, and not to the box behind them. */
  private letters: Container[] = [];
  private split: Split | null = null;
  private trace: Graphics | null = null;

  /** What a player shows right now, instead of the picture. */
  private live: Texture | null = null;

  constructor(private readonly textures: TextureStore, private readonly editing = false) {}

  update(node: SceneNode, resolution: number, force = false, live: Texture | null = null): void {
    const previous = this.node;
    const rescaled = isDrawn(node) && resolution !== this.resolution;
    const switched = live !== this.live;
    if (node === previous && !rescaled && !force && !switched) return;
    this.node = node;
    this.live = live;
    this.resolution = resolution;

    const c = this.container;
    c.pivot.set(node.width / 2, node.height / 2);
    c.position.set(node.x + node.width / 2, node.y + node.height / 2);
    c.rotation = toRadians(node.rotation);
    c.alpha = node.opacity;
    c.visible = node.visible;

    if (!previous || previous.blur !== node.blur || previous.blend !== node.blend) {
      for (const filter of this.effects) filter.destroy();
      this.effects = effectFilters(node, c);
      c.filters = this.effects;
      this.animated = false;
    }
    const moved = previous !== null && !force && !rescaled && !switched && sameContent(previous, node);
    if (moved) return;
    this.clear();
    if (node.type === "shape") this.drawShape(node);
    else if (node.type === "text") this.drawText(node);
    else if (node.type === "path") this.drawPath(node);
    else if (node.type === "table") this.drawTable(node);
    else if (node.type === "chart") this.drawChart(node);
    else if (node.type === "audio") {
      this.drawShadow(node, (ctx) => {
        ctx.beginPath();
        ctx.roundRect(0, 0, node.width, node.height, Math.min(node.width, node.height) * 0.28);
        ctx.fill();
      });
      this.container.addChild(drawAudio(node));
    } else this.drawImage(node);
    if (node.type === "video" && this.editing) this.container.addChild(drawPlayMark(node.width, node.height));
  }

  /** Moves away from the design, as calculated by an animation. Null returns to it. */
  pose(pose: Pose | null): void {
    const { node, container: c } = this;
    if (!node) return;
    const { x, y, scale, rotation, opacity } = pose ?? REST;
    c.position.set(node.x + node.width / 2 + x, node.y + node.height / 2 + y);
    c.scale.set(scale);
    c.rotation = toRadians(node.rotation + rotation);
    c.alpha = node.opacity * Math.min(1, Math.max(0, opacity));
    if (pose && !pose.visible) c.visible = false;
    if (pose && (pose.blur > 0.05 || pose.tint > 0)) {
      this.motion ??= new MotionFilters(c);
      c.filters = [...this.effects, ...this.motion.at(pose.blur, pose.tint, pose.color)];
      this.animated = true;
    } else if (this.animated) {
      c.filters = this.effects;
      this.animated = false;
    }
    this.poseParts(node, pose?.parts ?? []);
    this.poseTrace(node, pose?.draw ?? 1);
    this.wipe?.destroy();
    this.wipe = null;
    c.mask = null;
    if (!pose || pose.insetLeft + pose.insetRight + pose.insetTop + pose.insetBottom <= 0) return;
    const margin = bleed(node) + (node.shadow ? Math.hypot(node.shadow.x, node.shadow.y) + softEdge(node.shadow) : 0);
    const [w, h] = [node.width + margin * 2, node.height + margin * 2];
    const width = Math.max(0, w * (1 - pose.insetLeft - pose.insetRight));
    const height = Math.max(0, h * (1 - pose.insetTop - pose.insetBottom));
    if (width === 0 || height === 0) c.visible = false;
    else {
      this.wipe = new Graphics().rect(w * pose.insetLeft - margin, h * pose.insetTop - margin, width, height).fill(0xffffff);
      c.addChild(this.wipe);
      c.mask = this.wipe;
    }
  }

  private animated = false;

  /** Shows a text as separate parts for as long as they move. */
  private poseParts(node: SceneNode, motions: Pose["parts"]): void {
    const unit = node.type === "text" ? motions[0]?.unit : undefined;
    if (node.type !== "text" || unit === undefined) {
      if (!this.split?.container.visible) return;
      this.split.container.visible = false;
      for (const child of this.container.children) child.alpha = 1;
      for (const l of this.letters) l.renderable = true;
      return;
    }
    if (this.split?.unit !== unit) {
      this.split?.destroy();
      this.split = splitLetters(node, unit, this.resolution, bleed(node));
      if (this.split) this.container.addChild(this.split.container);
    }
    const { split } = this;
    if (!split) return;
    split.container.visible = true;
    const [first] = motions;
    // The box and the shadow come and go with the text as a whole.
    const alpha = !first || first.kind === "emphasis" ? 1 : first.kind === "in" ? first.time : 1 - first.time;
    for (const child of this.container.children) if (child !== split.container) child.alpha = alpha;
    for (const l of this.letters) l.renderable = false;
    split.parts.forEach(({ sprite, x, y }, i) => {
      const p = partPose(motions, i, split.parts.length);
      sprite.visible = p.visible;
      sprite.position.set(x + p.x, y + p.y);
      sprite.scale.set(split.scale * p.scale);
      sprite.rotation = toRadians(p.rotation);
      sprite.alpha = Math.min(1, Math.max(0, p.opacity));
    });
  }

  /** Draws the outline up to a fraction of its length. The area appears at the end. */
  private poseTrace(node: SceneNode, part: number): void {
    if (part >= 1 || (node.type !== "path" && node.type !== "shape")) {
      if (!this.trace) return;
      this.trace.destroy();
      this.trace = null;
      for (const child of this.container.children) child.alpha = 1;
      return;
    }
    if (!this.trace) this.container.addChild((this.trace = new Graphics()));
    for (const child of this.container.children) child.alpha = child === this.trace ? 1 : Math.max(0, part * 4 - 3);
    const path = node.type === "path" ? node : shapeToPath(node);
    const width = strokeWidthOf(path) || Math.max(2, Math.min(node.width, node.height) * 0.01);
    const color = path.stroke?.color ?? (path.fill?.type === "solid" ? path.fill.color : path.fill?.stops[0]?.color) ?? "#202020";
    this.trace.clear();
    for (const s of localPath(path)) {
      const line = flatten(s);
      const lengths = line.slice(1).map((p, i) => Math.hypot(p.x - (line[i]?.x ?? 0), p.y - (line[i]?.y ?? 0)));
      let left = lengths.reduce((a, b) => a + b, 0) * Math.max(0, part);
      const [start] = line;
      if (!start || left <= 0) continue;
      this.trace.moveTo(start.x, start.y);
      for (const [i, length] of lengths.entries()) {
        const [a, b] = [line[i], line[i + 1]];
        if (!a || !b || left <= 0) break;
        const t = length > 0 ? Math.min(1, left / length) : 1;
        this.trace.lineTo(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
        left -= length;
      }
    }
    this.trace.stroke({ color, alpha: path.stroke?.opacity ?? 1, width, join: "round", cap: "round" });
  }

  private clear(): void {
    this.split?.destroy();
    this.split = null;
    this.trace = null;
    this.letters = [];
    for (const child of this.container.removeChildren()) child.destroy();
    this.glass?.destroy();
    this.glass = null;
    this.container.mask = null;
    this.wipe = null;
    this.gradient?.destroy();
    this.gradient = null;
    this.crop?.destroy(false);
    this.crop = null;
    this.shadow?.destroy(true);
    this.shadow = null;
    for (const picture of this.pictures) picture.destroy(true);
    this.pictures = [];
  }

  /** The shadow of whatever `draw` paints in the coordinates of the object. */
  private drawShadow(node: SceneNode, draw: (ctx: CanvasRenderingContext2D) => void): void {
    if (!node.shadow || node.shadow.opacity === 0) return;
    const cast = castShadow(node.shadow, node.width, node.height, bleed(node), draw);
    if (!cast) return;
    this.shadow = cast.texture;
    const offset = shadowOffset(node, node.shadow);
    const sprite = new Sprite(cast.texture);
    sprite.setSize(cast.width, cast.height);
    sprite.position.set(cast.x + offset.x, cast.y + offset.y);
    this.container.addChild(sprite);
  }

  private drawShape(node: ShapeNode): void {
    this.drawShadow(node, (ctx) => {
      const path = () => {
        ctx.beginPath();
        shapePath(new CanvasPath(ctx), node.shape, node.width, node.height, node.cornerRadii);
      };
      if (node.fill && node.shape !== "line") {
        path();
        ctx.globalAlpha = node.fill.opacity;
        ctx.fill();
      }
      if (node.stroke && node.stroke.width > 0) {
        path();
        ctx.globalAlpha = node.stroke.opacity;
        ctx.lineWidth = node.stroke.width;
        ctx.lineJoin = node.shape === "rectangle" ? "miter" : "round";
        ctx.lineCap = "round";
        ctx.stroke();
      }
    });
    if (node.blur?.target === "behind" && node.blur.radius > 0 && node.shape !== "line") {
      const pane = new Graphics();
      shapePath(pane, node.shape, node.width, node.height, node.cornerRadii);
      pane.fill(0xffffff);
      this.glass = glassFilter(this.container, node.blur.radius);
      pane.filters = [this.glass];
      this.container.addChild(pane);
    }
    const g = new Graphics();
    if (node.fill && node.shape !== "line") {
      shapePath(g, node.shape, node.width, node.height, node.cornerRadii);
      this.gradient = applyFill(g, node.fill);
    }
    if (node.stroke && node.stroke.width > 0) {
      shapePath(g, node.shape, node.width, node.height, node.cornerRadii);
      g.stroke({
        color: node.stroke.color,
        alpha: node.stroke.opacity,
        width: node.stroke.width,
        join: node.shape === "rectangle" ? "miter" : "round",
        cap: "round",
      });
    }
    this.container.addChild(g);
  }

  private drawText(node: TextNode): void {
    const { style } = node;
    const { lines, indents: [indent = 0], height, plain } = layoutText(node);
    const anchor = style.align === "left" ? 0 : style.align === "center" ? 0.5 : 1;
    const { background, outline } = style;
    if (background) {
      const areas = textBackdrop(node);
      const corners = [background.radius, background.radius, background.radius, background.radius] as const;
      this.drawShadow(node, (ctx) => {
        ctx.globalAlpha = background.opacity;
        ctx.beginPath();
        for (const { x, y, width: w, height: h } of areas) ctx.roundRect(x, y, w, h, background.radius);
        ctx.fill();
      });
      for (const { x, y, width: w, height: h } of areas) {
        const g = new Graphics();
        roundedRect(g, w, h, [...corners]);
        g.fill({ color: background.color, alpha: background.opacity });
        g.position.set(x, y);
        this.container.addChild(g);
      }
    }
    const line = outline ? outline.width * 2 : 0;
    // A box behind the text casts the shadow. Without one, the letters do. Their shadow is a picture
    // of its own, because it needs far fewer pixels than sharp letters.
    if (!background) this.drawShadow(node, (ctx) => paintLetters(ctx, node, line));
    // Room for glyphs that reach outside of their line box.
    const padding = Math.ceil(Math.max(style.fontSize * 0.25, line / 2));
    const limit = MAX_TEXT_TEXTURE / (Math.max(node.width, height, 1) + (outline ? padding * 2 : 0));
    const letters = (text: string, x: number, y: number, side: number, own: TextStyle = style) => {
      const view = new Text({ text, resolution: Math.min(this.resolution, limit), anchor: { x: side, y: 0 }, style: { ...look, fontWeight: `${own.fontWeight}` as "400", fontStyle: own.italic ? "italic" : "normal", fill: own.color } });
      // The library counts the outline as part of the text. The letters have to stay in place.
      view.position.set(x + line * side - line / 2, y - line / 2);
      this.container.addChild(view);
      this.letters.push(view);
    };
    const look = {
      fontFamily: fontFamilies(style.fontFamily),
      fontSize: style.fontSize,
      align: style.align,
      lineHeight: style.fontSize * style.lineHeight,
      letterSpacing: style.letterSpacing,
      padding,
      ...(outline && line > 0 && { stroke: { color: outline.color, width: line, join: "round" as const } }),
    };
    // Below the letters, so that their outline keeps them readable.
    for (const { x, y, width: w, height: h, color } of underlines(node)) {
      const g = new Graphics();
      if (outline && line > 0) g.rect(x - line / 2, y - line / 2, w + line, h + line).fill(outline.color);
      this.container.addChild(g.rect(x, y, w, h).fill(color));
      this.letters.push(g);
    }
    const top = (i: number) => i * style.fontSize * style.lineHeight;
    // The library counts how far slanted letters lean over as part of a line, which would shift
    // centred and right-aligned ones. Those are placed one by one.
    if (!plain) measureLines(node).forEach(({ runs }, i) => runs.forEach((r) => r.text && letters(r.text, r.x, top(i), 0, r.style)));
    else if (style.italic && anchor > 0) measureLines(node).forEach(({ text, x }, i) => text && letters(text, x, top(i), 0));
    else letters(lines.map((l) => l.text).join("\n"), indent + (node.width - indent) * anchor, 0, anchor);
    if (indent > 0) measureLines(node).forEach(({ marker }, i) => marker && letters(marker.text, marker.x, top(i), 0));
  }

  private drawPath(node: PathNode): void {
    this.drawShadow(node, (ctx) => paintPath(ctx, node, false));
    if (node.blur?.target === "behind" && node.blur.radius > 0 && node.fill) {
      this.glass = glassFilter(this.container, node.blur.radius);
      const pane = this.addPicture(node, bleed(node), (ctx) => paintPath(ctx, { ...node, fill: { type: "solid", color: "#FFFFFF", opacity: 1 }, stroke: null }, false));
      if (pane) pane.filters = [this.glass];
    }
    this.addPicture(node, bleed(node), (ctx) => paintPath(ctx, node, true));
  }

  private drawTable(node: TableNode): void {
    const areas = cellAreas(node);
    const borders = borderAreas(node);
    this.drawShadow(node, (ctx) => {
      for (const { x, y, width, height } of [...areas, ...borders]) ctx.fillRect(x, y, width, height);
      paintCells(ctx, node, false);
    });
    const cells = new Graphics();
    for (const { x, y, width, height, color } of areas) cells.rect(x, y, width, height).fill(color);
    this.container.addChild(cells);
    if (node.border && borders.length > 0) {
      const lines = new Graphics();
      for (const { x, y, width, height } of borders) lines.rect(x, y, width, height).fill(node.border.color);
      // For all lines together, so that their crossings are not darker.
      lines.alpha = node.border.opacity;
      this.container.addChild(lines);
    }
    if (node.cells.every((line) => line.every((c) => c.text === ""))) return;
    // One picture for all cells. A texture for each of them would cost far more.
    this.addPicture(node, 0, (ctx) => paintCells(ctx, node, true));
  }

  private drawChart(node: ChartNode): void {
    this.drawShadow(node, (ctx) => paintChart(ctx, node, false));
    this.addPicture(node, bleed(node), (ctx) => paintChart(ctx, node, true));
  }

  /** What `paint` draws in the coordinates of the object, with some room around it. */
  private addPicture(node: SceneNode, margin: number, paint: (ctx: CanvasRenderingContext2D) => void): Sprite | null {
    const [w, h] = [node.width + margin * 2, node.height + margin * 2];
    const scale = Math.min(this.resolution, MAX_TEXT_TEXTURE / Math.max(w, h, 1));
    const canvas = Object.assign(document.createElement("canvas"), { width: Math.max(1, Math.ceil(w * scale)), height: Math.max(1, Math.ceil(h * scale)) });
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.scale(scale, scale);
    ctx.translate(margin, margin);
    paint(ctx);
    const texture = Texture.from(canvas, true);
    this.pictures.push(texture);
    const sprite = new Sprite(texture);
    sprite.setSize(canvas.width / scale, canvas.height / scale);
    sprite.position.set(-margin, -margin);
    this.container.addChild(sprite);
    return sprite;
  }

  private drawImage(node: ImageNode | VideoNode): void {
    const { width: w, height: h } = node;
    const still = this.textures.get(pictureOf(node) ?? "");
    const texture = this.live ?? still;
    const rounded = node.cornerRadii.some((r) => r > 0);
    if (!texture) {
      const g = new Graphics();
      roundedRect(g, w, h, node.cornerRadii);
      g.fill({ color: 0x8068f5, alpha: 0.12 });
      this.container.addChild(g);
      return;
    }
    // The shadow is made only once. The outline of a video hardly ever changes.
    const picture: unknown = (still ?? texture).source.resource;
    const { width: pw, height: ph } = still ?? texture;
    if (picture instanceof ImageBitmap)
      this.drawShadow(node, (ctx) => {
        ctx.beginPath();
        roundedRect(new CanvasPath(ctx), w, h, node.cornerRadii);
        ctx.clip();
        const { source: s, target: d } = placePicture({ width: pw, height: ph }, node);
        ctx.drawImage(picture, s.x, s.y, s.width, s.height, d.x, d.y, d.width, d.height);
      });
    const sprite = new Sprite(texture);
    const { source, target } = placePicture(texture, node);
    if (source.width > 0 && source.height > 0 && (source.width < texture.width || source.height < texture.height)) {
      this.crop = new Texture({ source: texture.source, frame: new Rectangle(source.x, source.y, source.width, source.height) });
      sprite.texture = this.crop;
    }
    sprite.setSize(target.width, target.height);
    sprite.position.set(target.x, target.y);
    this.container.addChild(sprite);
    if (rounded) {
      const mask = new Graphics();
      roundedRect(mask, w, h, node.cornerRadii);
      mask.fill(0xffffff);
      this.container.addChild(mask);
      sprite.mask = mask;
    }
  }

  destroy(): void {
    this.clear();
    this.motion?.destroy();
    for (const filter of this.effects) filter.destroy();
    this.container.destroy();
  }
}

interface Split { unit: string; container: Container; scale: number; parts: { sprite: Sprite; x: number; y: number }[]; destroy(): void }

/** One picture of the whole text, cut into its parts. */
function splitLetters(node: TextNode, unit: "line" | "word" | "letter", resolution: number, margin: number): Split | null {
  const [w, h] = [node.width + margin * 2, node.height + margin * 2];
  const scale = Math.min(resolution, MAX_TEXT_TEXTURE / Math.max(w, h, 1));
  const canvas = Object.assign(document.createElement("canvas"), { width: Math.max(1, Math.ceil(w * scale)), height: Math.max(1, Math.ceil(h * scale)) });
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.scale(scale, scale);
  ctx.translate(margin, margin);
  const { outline } = node.style;
  const line = outline ? outline.width * 2 : 0;
  if (outline) ctx.strokeStyle = outline.color;
  if (outline && line > 0) {
    ctx.fillStyle = outline.color;
    for (const u of underlines(node)) ctx.fillRect(u.x - line / 2, u.y - line / 2, u.width + line, u.height + line);
  }
  paintLetters(ctx, node, line, true, false);
  for (const u of underlines(node)) {
    ctx.fillStyle = u.color;
    ctx.fillRect(u.x, u.y, u.width, u.height);
  }
  const texture = Texture.from(canvas, true);
  const container = new Container();
  const frames: Texture[] = [];
  const parts = textParts(node, unit, margin).flatMap((r) => {
    // Whole pixels, so that neighbours meet exactly.
    const pixel = (v: number, end: number) => Math.min(end, Math.max(0, Math.round((v + margin) * scale)));
    const [x0, y0, x1, y1] = [pixel(r.x, canvas.width), pixel(r.y, canvas.height), pixel(r.x + r.width, canvas.width), pixel(r.y + r.height, canvas.height)];
    if (x1 <= x0 || y1 <= y0) return [];
    const frame = new Texture({ source: texture.source, frame: new Rectangle(x0, y0, x1 - x0, y1 - y0) });
    frames.push(frame);
    const sprite = new Sprite({ texture: frame, anchor: 0.5 });
    container.addChild(sprite);
    return [{ sprite, x: (x0 + x1) / 2 / scale - margin, y: (y0 + y1) / 2 / scale - margin }];
  });
  return {
    unit, container, scale: 1 / scale, parts,
    destroy: () => {
      if (!container.destroyed) container.destroy({ children: true });
      for (const f of frames) f.destroy(false);
      texture.destroy(true);
    },
  };
}

/** Drawn as a picture, whose sharpness has to follow the zoom. */
export const isDrawn = (n: SceneNode) => n.type === "text" || n.type === "table" || n.type === "chart" || n.type === "path";

/** How far the object itself is drawn over its frame. */
function bleed(node: SceneNode): number {
  if (node.type === "image" || node.type === "video" || node.type === "audio") return 0;
  if (node.type === "shape") return node.stroke?.width ?? 0;
  if (node.type === "path") return strokeWidthOf(node) * 1.5 + 1;
  if (node.type === "table") return (node.border?.width ?? 0) / 2;
  if (node.type === "chart") return node.style.fontSize * 0.5;
  const { fontSize, background, outline } = node.style;
  return Math.max(fontSize * 0.25, background?.padding ?? 0, outline?.width ?? 0);
}

/** The offset in the coordinates of the object, so that the light comes from the same side for all. */
function shadowOffset(node: SceneNode, { x, y }: Shadow): { x: number; y: number } {
  const angle = -toRadians(node.rotation);
  return { x: x * Math.cos(angle) - y * Math.sin(angle), y: x * Math.sin(angle) + y * Math.cos(angle) };
}

/** True when only position, rotation, opacity or metadata differ. */
function sameContent(a: SceneNode, b: SceneNode): boolean {
  if (a.blur !== b.blur || a.width !== b.width || a.shadow !== b.shadow || (b.shadow && a.rotation !== b.rotation)) return false;
  if (a.type === "text" && b.type === "text") return a.text === b.text && a.style === b.style && a.spans === b.spans && a.levels === b.levels;
  if (a.height !== b.height) return false;
  if (a.type === "shape" && b.type === "shape")
    return a.shape === b.shape && a.fill === b.fill && a.stroke === b.stroke && a.cornerRadii === b.cornerRadii;
  if (a.type === "path" && b.type === "path") return a.paths === b.paths && a.fill === b.fill && a.stroke === b.stroke && a.fillRule === b.fillRule && a.scaleStroke === b.scaleStroke;
  if (a.type === "table" && b.type === "table")
    return a.columns === b.columns && a.rows === b.rows && a.cells === b.cells && a.style === b.style && a.padding === b.padding
      && a.valign === b.valign && a.fill === b.fill && a.stripe === b.stripe && a.border === b.border && a.header === b.header;
  if (a.type === "chart" && b.type === "chart")
    return a.kind === b.kind && a.categories === b.categories && a.series === b.series && a.colors === b.colors && a.stacked === b.stacked && a.legend === b.legend
      && a.labels === b.labels && a.axis === b.axis && a.min === b.min && a.max === b.max && a.style === b.style;
  if (a.type === "audio" && b.type === "audio") return a.color === b.color;
  if ((a.type === "image" || a.type === "video") && a.type === b.type)
    return pictureOf(a) === pictureOf(b) && a.fit === b.fit && a.crop === b.crop && a.cornerRadii === b.cornerRadii;
  return false;
}
