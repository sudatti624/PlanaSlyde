import { morphAt, planMorph, type Morph } from "@/engine/morph";
import "pixi.js/unsafe-eval";
import { autoDetectRenderer, Container, Graphics, Sprite, Ticker, type Renderer, type Texture } from "pixi.js";
import type { Poses } from "@/engine/animation";
import { slideRect } from "@/engine/flowGeometry";
import { rectsIntersect, toRadians, type Point, type Rect } from "@/engine/geometry";
import type { ImageMime, PlanaDocument, Slide } from "@/engine/model";
import { cameraBounds, type Layer, type TransitionFrame } from "@/engine/transition";
import { readBehind, readsBehind } from "./effects";
import { SlideTextures } from "./SlideTextures";
import { SlideView } from "./SlideView";
import { TextureStore } from "./TextureStore";

export interface PlayerFrame {
  doc: PlanaDocument;
  current: string;
  /** Set while a transition is running. */
  transition: { from: string; to: string; frame: TransitionFrame } | null;
  /** State of the animations by slide id. */
  poses: ReadonlyMap<string, Poses>;
}

interface Stage { slide: string; container: Container; view: SlideView; mask: Graphics }

/** Draws a presentation: one slide, or two slides and a transition between them. */
export class PlayerRenderer {
  private readonly images = new TextureStore();
  private readonly textures: SlideTextures;
  private readonly root = new Container();
  private readonly world = new Container();
  private readonly neighbours = new Container();
  private readonly frameMask = new Graphics();
  private readonly stages: [Stage, Stage];
  private last: PlayerFrame | null = null;
  private pending = 0;
  private destroyed = false;
  private force = false;
  /** Whatever plays on the slides. */
  media: { texture(nodeId: string): Texture | null } | null = null;
  /** For files: nothing may be missing in a frame, however long it takes. */
  offline = false;
  /** Number of frames drawn. Used by the tests. */
  frames = 0;

  private constructor(private readonly renderer: Renderer, private readonly transparent: boolean) {
    this.textures = new SlideTextures(renderer, this.images, () => this.invalidate(), transparent);
    const stage = (): Stage => {
      const container = new Container();
      const mask = new Graphics();
      const view = new SlideView(this.images, false, this.transparent);
      container.addChild(view.container, mask);
      return { slide: "", container, view, mask };
    };
    this.stages = [stage(), stage()];
    this.world.addChild(this.neighbours, this.stages[0].container, this.stages[1].container);
    this.root.addChild(this.world, this.frameMask);
  }

  /** `transparent` leaves out all backgrounds, for programs that put the slides over something else. */
  static async create(canvas: HTMLCanvasElement, transparent = false): Promise<PlayerRenderer> {
    Ticker.system.autoStart = false;
    Ticker.system.stop();
    const renderer = await autoDetectRenderer({
      preference: ["webgl"], canvas, width: 1, height: 1, antialias: true, resolution: window.devicePixelRatio, autoDensity: true, backgroundAlpha: transparent ? 0 : 1,
    });
    return new PlayerRenderer(renderer, transparent);
  }

  resize(width: number, height: number, resolution = window.devicePixelRatio): void {
    this.renderer.resize(Math.max(1, width), Math.max(1, height), resolution);
    this.invalidate();
  }

  async loadTexture(id: string, bytes: Uint8Array, mime: ImageMime): Promise<void> {
    if (await this.images.load(id, bytes, mime)) this.redraw();
  }

  redraw(): void {
    this.force = true;
    this.textures.refresh();
    this.invalidate();
  }

  /** Shows the last state again, with new pictures of what is playing. */
  invalidate(): void {
    if (this.pending !== 0 || this.destroyed) return;
    this.pending = requestAnimationFrame(() => {
      this.pending = 0;
      if (this.last) this.draw(this.last);
    });
  }

  draw(state: PlayerFrame): void {
    if (this.destroyed) return;
    this.last = state;
    cancelAnimationFrame(this.pending);
    this.pending = 0;
    const { doc, transition } = state;
    const { width: w, height: h } = doc.slideSize;
    const { width: sw, height: sh } = this.renderer.screen;
    const fit = Math.min(sw / w, sh / h);
    Ticker.system.update(performance.now());
    this.textures.beginFrame(this.offline);
    // Setting a color would also make it opaque.
    if (!this.transparent) this.renderer.background.color = doc.flow.background;

    const resolution = Math.min(4, fit * this.renderer.resolution);
    const [first, second] = this.assign(transition ? [transition.from, transition.to] : [state.current]);
    for (const stage of [first, second]) {
      const slide: Slide | undefined = stage ? doc.slides[stage.slide] : undefined;
      if (!stage || !slide) continue;
      if (transition?.frame.kind === "morph" && stage === second) {
        const from = doc.slides[transition.from];
        if (!from) continue;
        if (this.morph?.from !== from || this.morph.to !== slide) this.morph = planMorph(from, slide, state.poses.get(from.id), state.poses.get(slide.id));
        const { slide: between, poses } = morphAt(this.morph, transition.frame.time);
        stage.view.update(between, doc.slideSize, resolution, { force: this.force, live: this.media?.texture });
        stage.view.pose(poses);
        continue;
      }
      stage.view.update(slide, doc.slideSize, resolution, { force: this.force, live: this.media?.texture });
      stage.view.pose(state.poses.get(slide.id) ?? null);
    }
    if (transition?.frame.kind !== "morph") this.morph = null;
    this.force = false;
    for (const s of this.stages) {
      s.container.visible = s === first || s === second;
      s.mask.clear();
    }
    this.neighbours.visible = false;

    if (transition?.frame.kind === "camera" && first && second) {
      const { camera } = transition.frame;
      const scale = (fit * w) / camera.width;
      this.world.pivot.set(camera.x, camera.y);
      this.world.position.set(sw / 2, sh / 2);
      this.world.scale.set(scale);
      this.world.rotation = -toRadians(camera.rotation);
      this.world.mask = null;
      this.frameMask.clear();
      for (const [stage, id] of [[first, transition.from], [second, transition.to]] as const) {
        const r = slideRect(doc, id);
        this.place(stage, { x: r.x, y: r.y, scale: 1, alpha: 1, clip: null }, w, h);
      }
      const view = cameraBounds({ ...camera, width: sw / scale }, sw / sh);
      this.drawNeighbours(doc, view, scale, [transition.from, transition.to]);
    } else {
      this.world.pivot.set(0);
      this.world.rotation = 0;
      this.world.position.set((sw - w * fit) / 2, (sh - h * fit) / 2);
      this.world.scale.set(fit);
      this.frameMask.clear().rect(this.world.x, this.world.y, w * fit, h * fit).fill(0xffffff);
      this.world.mask = this.frameMask;
      const whole: Layer = { slide: "to", x: 0, y: 0, scale: 1, alpha: 1, clip: null };
      const layers = transition?.frame.kind === "layers" ? transition.frame.layers : [whole];
      if (!transition && first) this.place(first, { x: 0, y: 0, scale: 1, alpha: 1, clip: null }, w, h);
      for (const [stage, name] of [[first, "from"], [second, "to"]] as const) {
        if (!transition || !stage) continue;
        const layer = layers.find((l) => l.slide === name);
        stage.container.visible = layer !== undefined;
        if (!layer) continue;
        const inset = (1 - layer.scale) / 2;
        this.place(stage, { ...layer, x: (layer.x + inset) * w, y: (layer.y + inset) * h }, w, h);
      }
    }
    readBehind(this.renderer, [first, second].some((s) => s && readsBehind(doc.slides[s.slide]?.nodes ?? [])));
    this.renderer.render({ container: this.root });
    this.frames++;
  }

  private morph: Morph | null = null;

  /** Reuses the view that already shows a slide. The incoming slide is always on top. */
  private assign(ids: string[]): [Stage | null, Stage | null] {
    const free = [...this.stages];
    const result: (Stage | null)[] = ids.map((id) => {
      const index = free.findIndex((s) => s.slide === id);
      return index < 0 ? null : (free.splice(index, 1)[0] ?? null);
    });
    ids.forEach((id, i) => {
      if (result[i]) return;
      const stage = free.shift();
      if (!stage) return;
      stage.view.destroy();
      stage.view = new SlideView(this.images, false, this.transparent);
      stage.container.addChildAt(stage.view.container, 0);
      stage.slide = id;
      result[i] = stage;
    });
    const top = result[1] ?? result[0];
    if (top) this.world.setChildIndex(top.container, this.world.children.length - 1);
    return [result[0] ?? null, result[1] ?? null];
  }

  private place(stage: Stage, layer: Pick<Layer, "x" | "y" | "scale" | "alpha" | "clip">, w: number, h: number): void {
    const { container, mask, view } = stage;
    container.position.set(layer.x, layer.y);
    container.scale.set(layer.scale);
    container.alpha = layer.alpha;
    // Objects that reach over the edge belong to the slide only as far as it is visible.
    const clip: Rect = layer.clip ?? { x: 0, y: 0, width: 1, height: 1 };
    mask.rect(clip.x * w, clip.y * h, clip.width * w, clip.height * h).fill(0xffffff);
    view.container.mask = mask;
  }

  private drawNeighbours(doc: PlanaDocument, visible: Rect, scale: number, skip: string[]): void {
    this.neighbours.visible = true;
    for (const child of this.neighbours.removeChildren()) child.destroy();
    for (const id of doc.slideOrder) {
      const slide = doc.slides[id];
      const rect = slideRect(doc, id);
      if (!slide || skip.includes(id) || !rectsIntersect(rect, visible)) continue;
      const texture = this.textures.get(slide, doc.slideSize, rect.width * scale * this.renderer.resolution);
      if (!texture) continue;
      const sprite = new Sprite(texture);
      sprite.position.set(rect.x, rect.y);
      sprite.setSize(rect.width, rect.height);
      this.neighbours.addChild(sprite);
    }
  }

  /** From the window to the slide, while no transition is running. */
  slidePoint(x: number, y: number): Point {
    const { world } = this;
    return { x: (x - world.x) / world.scale.x, y: (y - world.y) / world.scale.y };
  }

  destroy(): void {
    this.destroyed = true;
    cancelAnimationFrame(this.pending);
    for (const s of this.stages) s.view.destroy();
    this.textures.clear();
    this.images.clear();
    this.root.destroy({ children: true });
    this.renderer.destroy();
  }
}
