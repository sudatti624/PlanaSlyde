import { Container, Graphics, Sprite, Text, type Renderer } from "pixi.js";
import { rectsIntersect, type Point, type Rect } from "@/engine/geometry";
import { curvePoint, edgeCurve, inPort, outPort, slideRect, type Curve } from "@/engine/flowGeometry";
import type { PlanaDocument } from "@/engine/model";
import { toScreen, toWorld, type Viewport } from "@/engine/viewport";
import { SlideTextures } from "./SlideTextures";
import { APP_FONT } from "@/engine/fonts";
import { fontFamilies } from "./text";
import type { TextureStore } from "./TextureStore";

export interface FlowScene {
  doc: PlanaDocument;
  selectedSlides: readonly string[];
  selectedEdge: string | null;
  /** Slides that playback visits when nobody chooses a branch. */
  route: ReadonlySet<string>;
  /** Connection being drawn. */
  pending: Curve | null;
  target: string | null;
  textColor: string;
  mutedColor: string;
}

const ROUTE = 0x8068f5;
const START = 0xff5798;

interface Item { sprite: Sprite; label: Text }

/** Slides and connections of the flow canvas, drawn in screen space. */
export class FlowLayer {
  readonly container = new Container();
  private readonly lines = new Graphics();
  private readonly sheets = new Graphics();
  private readonly marks = new Graphics();
  private readonly pictures = new Container();
  private readonly labels = new Container();
  private readonly items = new Map<string, Item>();
  private readonly textures: SlideTextures;

  constructor(renderer: Renderer, images: TextureStore, onChange: () => void) {
    this.textures = new SlideTextures(renderer, images, onChange);
    this.container.addChild(this.lines, this.sheets, this.pictures, this.marks, this.labels);
  }

  draw(scene: FlowScene, view: Viewport, screen: { width: number; height: number }): void {
    const { doc } = scene;
    this.textures.beginFrame();
    const a = toWorld({ x: 0, y: 0 }, view);
    const visible: Rect = { x: a.x, y: a.y, width: screen.width / view.zoom, height: screen.height / view.zoom };
    const width = doc.slideSize.width * view.zoom;
    const height = doc.slideSize.height * view.zoom;
    const lines = this.lines.clear();
    const sheets = this.sheets.clear();
    const marks = this.marks.clear();

    for (const e of doc.flow.edges) {
      const curve = edgeCurve(doc, e).map((p) => toScreen(p, view)) as unknown as Curve;
      const main = e.isDefault && scene.route.has(e.from);
      // The selected one lies on top, because others may pass behind slides.
      if (e.id === scene.selectedEdge) this.connection(marks, curve, START, 3.5, width);
      else this.connection(lines, curve, main ? ROUTE : scene.mutedColor, main ? 2.5 : 1.75, width);
    }
    if (scene.pending) this.connection(marks, scene.pending.map((p) => toScreen(p, view)) as unknown as Curve, START, 2.5, width);

    const gone = new Set(this.items.keys());
    doc.slideOrder.forEach((id, index) => {
      const slide = doc.slides[id];
      const rect = slideRect(doc, id);
      if (!slide || !rectsIntersect(rect, visible)) return;
      gone.delete(id);
      const p = toScreen(rect, view);
      const item = this.item(id);
      for (let i = 4; i > 0; i--) sheets.roundRect(p.x - i * 2, p.y - i * 2 + 5, width + i * 4, height + i * 4, 6 + i * 2).fill({ color: 0x3b2f7a, alpha: 0.02 });
      sheets.rect(p.x, p.y, width, height).fill(0xffffff);

      const texture = this.textures.get(slide, doc.slideSize, width * window.devicePixelRatio);
      item.sprite.visible = texture !== null;
      if (texture) {
        item.sprite.texture = texture;
        item.sprite.position.set(p.x, p.y);
        item.sprite.setSize(width, height);
      }
      const selected = scene.selectedSlides.includes(id);
      const accent = scene.target === id ? START : ROUTE;
      if (selected || scene.target === id) marks.roundRect(p.x - 3, p.y - 3, width + 6, height + 6, 6).stroke({ color: accent, width: 2.5 });
      else marks.rect(p.x, p.y, width, height).stroke({ color: 0x3b2f7a, width: 1, alpha: 0.16 });

      if (width > 40) {
        const out = toScreen(outPort(rect), view);
        const into = toScreen(inPort(rect), view);
        marks.circle(into.x, into.y, 4).fill(0xffffff).stroke({ color: ROUTE, width: 1.5 });
        marks.circle(out.x, out.y, 6.5).fill(START).stroke({ color: 0xffffff, width: 2 });
      }
      const { label } = item;
      label.visible = width > 70;
      if (label.visible) {
        const start = doc.flow.startSlideId === id;
        const text = `${start ? "▶ " : ""}${index + 1}   ${slide.name}`;
        const color = scene.route.has(id) ? scene.textColor : scene.mutedColor;
        const limit = Math.max(4, Math.floor(width / 9));
        const short = text.length > limit ? `${text.slice(0, limit - 1)}…` : text;
        if (label.text !== short) label.text = short;
        if (label.tint !== Number.parseInt(color.slice(1), 16)) label.tint = color;
        label.position.set(Math.round(p.x), Math.round(p.y - 24));
      }
    });
    for (const id of gone) this.remove(id);
  }

  private item(id: string): Item {
    let item = this.items.get(id);
    if (!item) {
      const label = new Text({ text: "", style: { fontFamily: fontFamilies(APP_FONT), fontSize: 13, fontWeight: "600", fill: "#ffffff" } });
      item = { sprite: new Sprite(), label };
      this.pictures.addChild(item.sprite);
      this.labels.addChild(label);
      this.items.set(id, item);
    }
    return item;
  }

  private remove(id: string): void {
    const item = this.items.get(id);
    item?.sprite.destroy();
    item?.label.destroy();
    this.items.delete(id);
  }

  private connection(g: Graphics, curve: Curve, color: number | string, width: number, slideWidth: number): void {
    const [a, b, c, d] = curve;
    const arrow = Math.min(9, slideWidth * 0.12);
    g.moveTo(a.x, a.y).bezierCurveTo(b.x, b.y, c.x, c.y, d.x - arrow, d.y).stroke({ color, width, cap: "round" });
    const near: Point = curvePoint(curve, 0.98);
    const angle = Math.atan2(d.y - near.y, Math.max(0.001, d.x - near.x));
    const at = (r: number, side: number): number[] => [d.x - 5 - Math.cos(angle + side) * r, d.y - Math.sin(angle + side) * r];
    g.poly([d.x - 4, d.y, ...at(arrow, 0.5), ...at(arrow, -0.5)]).fill(color);
  }

  refresh(): void {
    this.textures.refresh();
  }

  clear(): void {
    for (const id of [...this.items.keys()]) this.remove(id);
    this.lines.clear();
    this.sheets.clear();
    this.marks.clear();
    this.textures.clear();
  }

  destroy(): void {
    this.clear();
    this.container.destroy({ children: true });
  }
}
