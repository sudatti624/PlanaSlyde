// Avoids `new Function` in PixiJS, which the content security policy forbids.
import "pixi.js/unsafe-eval";
import { autoDetectRenderer, Container, Graphics, Rectangle, Texture, Ticker, TilingSprite, type Renderer } from "pixi.js";
import type { Poses } from "@/engine/animation";
import type { ImageMime, Slide } from "@/engine/model";
import type { Viewport } from "@/engine/viewport";
import { readBehind, readsBehind } from "./effects";
import { FlowLayer, type FlowScene } from "./FlowLayer";
import { EMPTY_OVERLAY, Overlay, type OverlayState } from "./Overlay";
import { SlideView, type Size } from "./SlideView";
import { TextureStore } from "./TextureStore";

export interface SceneState {
  slide: Slide;
  size: Size;
  /** Node that is currently edited in an HTML overlay. */
  hiddenNodeId: string | null;
}

const GRID_SPACING = 24;
const ZOOM_SETTLE = 120;
const GRID_TEXTURE = 64;

/** Text is rasterized in steps, so that zooming does not redraw it on every frame. */
const textResolution = (scale: number) => 2 ** (Math.ceil(Math.log2(Math.min(8, Math.max(0.25, scale))) * 2) / 2);

function createGridTexture(): Texture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = GRID_TEXTURE;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.arc(GRID_TEXTURE / 2, GRID_TEXTURE / 2, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }
  return Texture.from(canvas);
}

/**
 * Draws the editing canvas on demand: a frame is produced only after
 * `invalidate`, never while the editor is idle.
 */
export class SceneRenderer {
  private readonly textures = new TextureStore();
  private readonly stage = new Container();
  private readonly world = new Container();
  private readonly plate = new Graphics();
  private readonly overlay = new Overlay();
  private readonly grid: TilingSprite;
  private readonly flowLayer: FlowLayer;
  private flow: FlowScene | null = null;
  private slideView: SlideView | null = null;
  private scene: SceneState | null = null;
  private view: Viewport = { x: 0, y: 0, zoom: 1 };
  private poses: Poses | null = null;
  private overlayState: OverlayState = EMPTY_OVERLAY;
  private frame = 0;
  private forceRedraw = false;
  /** Resolution of the text. Follows the zoom once it has come to rest. */
  private resolution = 0;
  private settle: ReturnType<typeof setTimeout> | undefined;
  private destroyed = false;
  /** Number of frames drawn since the start. Used by the performance tests. */
  frames = 0;

  private constructor(private readonly renderer: Renderer) {
    this.grid = new TilingSprite({ texture: createGridTexture(), width: 1, height: 1 });
    this.flowLayer = new FlowLayer(renderer, this.textures, () => this.invalidate());
    this.stage.addChild(this.grid, this.plate, this.world, this.flowLayer.container, this.overlay.graphics);
  }

  static async create(canvas: HTMLCanvasElement): Promise<SceneRenderer> {
    // PixiJS schedules housekeeping on this ticker. We advance it while drawing instead.
    Ticker.system.autoStart = false;
    Ticker.system.stop();
    const renderer = await autoDetectRenderer({
      // WebGPU is still marked experimental by PixiJS, see docs/adr/0002.
      preference: ["webgl"],
      canvas,
      width: 1,
      height: 1,
      antialias: true,
      backgroundAlpha: 0,
      resolution: window.devicePixelRatio,
      autoDensity: true,
    });
    return new SceneRenderer(renderer);
  }

  get rendererName(): string {
    return this.renderer.name;
  }

  resize(width: number, height: number): void {
    this.renderer.resize(Math.max(1, width), Math.max(1, height), window.devicePixelRatio);
    this.grid.setSize(width, height);
    this.invalidate();
  }

  /** Switches to the flow canvas. */
  setFlow(flow: FlowScene): void {
    this.flow = flow;
    if (this.scene) {
      this.slideView?.destroy();
      this.slideView = null;
      this.scene = null;
    }
    this.invalidate();
  }

  setScene(scene: SceneState): void {
    if (this.flow) {
      this.flow = null;
      this.flowLayer.clear();
    }
    if (this.scene?.slide.id !== scene.slide.id) {
      this.slideView?.destroy();
      this.slideView = new SlideView(this.textures, true);
      this.world.addChild(this.slideView.container);
    }
    this.scene = scene;
    this.invalidate();
  }

  /** Shows a moment of the animations instead of the design. */
  setPoses(poses: Poses | null): void {
    if (poses === this.poses) return;
    this.poses = poses;
    this.invalidate();
  }

  setViewport(viewport: Viewport): void {
    if (viewport.zoom !== this.view.zoom && this.resolution > 0) {
      clearTimeout(this.settle);
      this.settle = setTimeout(() => {
        this.settle = undefined;
        this.invalidate();
      }, ZOOM_SETTLE);
    }
    this.view = viewport;
    this.invalidate();
  }

  setOverlay(state: OverlayState): void {
    this.overlayState = state;
    this.invalidate();
  }

  setGridColor(color: string, alpha: number): void {
    this.grid.tint = color;
    this.grid.alpha = alpha;
    this.invalidate();
  }

  async loadTexture(id: string, bytes: Uint8Array, mime: ImageMime): Promise<void> {
    if (await this.textures.load(id, bytes, mime)) this.redraw();
  }

  /** Draws all nodes again, after fonts or textures have become available. */
  redraw(): void {
    this.flowLayer.refresh();
    this.forceRedraw = true;
    this.invalidate();
  }

  invalidate(): void {
    if (this.frame !== 0 || this.destroyed) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.draw();
    });
  }

  private draw(): void {
    const { view, scene } = this;
    Ticker.system.update(performance.now());
    if (scene && this.slideView) {
      if (this.settle === undefined) this.resolution = textResolution(view.zoom * this.renderer.resolution);
      const { width, height } = this.renderer.screen;
      this.slideView.update(scene.slide, scene.size, this.resolution, {
        visible: { x: -view.x / view.zoom, y: -view.y / view.zoom, width: width / view.zoom, height: height / view.zoom },
        hiddenNodeId: scene.hiddenNodeId,
        force: this.forceRedraw,
      });
      this.slideView.pose(this.poses);
      this.forceRedraw = false;
    }
    this.world.position.set(view.x, view.y);
    this.world.scale.set(view.zoom);
    this.drawGrid();
    this.drawPlate();
    if (this.flow) this.flowLayer.draw(this.flow, view, this.renderer.screen);
    this.overlay.draw(this.overlayState, view);
    readBehind(this.renderer, readsBehind(this.scene?.slide.nodes ?? []));
    this.renderer.render({ container: this.stage });
    this.frames++;
  }

  private drawGrid(): void {
    const { view } = this;
    // Doubles or halves the spacing to stay readable at any zoom level.
    const spacing = GRID_SPACING * view.zoom * 2 ** -Math.round(Math.log2(view.zoom));
    this.grid.tileScale.set(spacing / GRID_TEXTURE);
    this.grid.tilePosition.set(view.x % spacing, view.y % spacing);
  }

  /** Soft shadow below the slide. */
  private drawPlate(): void {
    const g = this.plate.clear();
    if (!this.scene) return;
    const { x, y, zoom } = this.view;
    const w = this.scene.size.width * zoom;
    const h = this.scene.size.height * zoom;
    for (let i = 10; i > 0; i--) {
      const s = i * 3;
      g.roundRect(x - s, y - s + 8, w + s * 2, h + s * 2, s + 2).fill({ color: 0x3b2f7a, alpha: 0.009 });
    }
    g.rect(x - 1, y - 1, w + 2, h + 2).fill({ color: 0x3b2f7a, alpha: 0.12 });
  }

  /** Renders any slide with the same code as the canvas. */
  snapshot(slide: Slide, size: Size, width: number, bare = false): HTMLCanvasElement {
    const resolution = width / size.width;
    const view = new SlideView(this.textures, false, bare);
    try {
      view.update(slide, size, Math.max(0.5, resolution));
      const source = this.renderer.extract.canvas({
        target: view.container,
        frame: new Rectangle(0, 0, size.width, size.height),
        resolution,
        antialias: true,
      });
      const copy = document.createElement("canvas");
      copy.width = source.width;
      copy.height = source.height;
      const context = copy.getContext("2d");
      context?.drawImage(source as HTMLCanvasElement, 0, 0);
      if (bare && context) {
        // PixiJS hands out colors that are already darkened by their transparency.
        const image = context.getImageData(0, 0, copy.width, copy.height);
        const { data } = image;
        for (let i = 0; i < data.length; i += 4) {
          const alpha = data[i + 3] ?? 0;
          if (alpha > 0 && alpha < 255) for (let k = i; k < i + 3; k++) data[k] = ((data[k] ?? 0) * 255) / alpha;
        }
        context.putImageData(image, 0, 0);
      }
      return copy;
    } finally {
      view.destroy();
    }
  }

  destroy(): void {
    this.destroyed = true;
    clearTimeout(this.settle);
    cancelAnimationFrame(this.frame);
    this.slideView?.destroy();
    this.flowLayer.destroy();
    this.textures.clear();
    this.stage.destroy({ children: true });
    this.renderer.destroy();
  }
}
