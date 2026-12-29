import { Rectangle, type Renderer, type Texture } from "pixi.js";
import type { Slide } from "@/engine/model";
import { textsOf } from "@/engine/table";
import { readBehind, readsBehind } from "./effects";
import { SlideView, type Size } from "./SlideView";
import { fontsReady, loadFonts } from "./text";
import type { TextureStore } from "./TextureStore";

interface Entry { slide: Slide; width: number; texture: Texture; complete: boolean; used: number }

const MAX_ENTRIES = 160;
const PER_FRAME = 2;

/** Pictures of whole slides, for canvases that show many of them at once. */
export class SlideTextures {
  private readonly entries = new Map<string, Entry>();
  private budget = PER_FRAME;
  private clock = 0;
  private pending = false;

  constructor(private readonly renderer: Renderer, private readonly images: TextureStore, private readonly onChange: () => void, private readonly bare = false) {}

  beginFrame(unlimited = false): void {
    this.budget = unlimited ? Infinity : PER_FRAME;
    this.clock++;
    this.pending = false;
  }

  /** Returns what is available. Better pictures follow in the next frames. */
  get(slide: Slide, size: Size, wantedWidth: number): Texture | null {
    const width = wantedWidth > 900 ? 1600 : wantedWidth > 360 ? 800 : 320;
    const entry = this.entries.get(slide.id);
    if (entry) entry.used = this.clock;
    if (entry && entry.slide === slide && entry.complete && entry.width >= width) return entry.texture;
    if (this.budget <= 0) {
      this.requestFrame();
      return entry?.texture ?? null;
    }
    this.budget--;
    const texts = textsOf(slide.nodes);
    const complete = texts.every(fontsReady);
    if (!complete) void loadFonts(texts).then(() => this.invalidate(slide.id));
    // An incomplete picture is replaced once its fonts have arrived, not on every frame.
    if (entry && entry.slide === slide && !entry.complete && entry.width >= width && !complete) return entry.texture;

    const view = new SlideView(this.images, false, this.bare);
    const resolution = width / size.width;
    view.update(slide, size, Math.max(0.25, resolution));
    readBehind(this.renderer, readsBehind(slide.nodes));
    const texture = this.renderer.generateTexture({ target: view.container, frame: new Rectangle(0, 0, size.width, size.height), resolution, antialias: true });
    view.destroy();
    entry?.texture.destroy(true);
    this.entries.set(slide.id, { slide, width, texture, complete, used: this.clock });
    this.evict();
    return texture;
  }

  private evict(): void {
    if (this.entries.size <= MAX_ENTRIES) return;
    const [oldest] = [...this.entries].filter(([, e]) => e.used < this.clock).sort((a, b) => a[1].used - b[1].used);
    if (!oldest) return;
    oldest[1].texture.destroy(true);
    this.entries.delete(oldest[0]);
  }

  private requestFrame(): void {
    if (this.pending) return;
    this.pending = true;
    queueMicrotask(this.onChange);
  }

  private invalidate(id: string): void {
    const entry = this.entries.get(id);
    if (entry) entry.width = 0;
    this.onChange();
  }

  /** Marks all pictures as outdated, e.g. after an image has been loaded. */
  refresh(): void {
    for (const entry of this.entries.values()) entry.width = 0;
  }

  clear(): void {
    for (const { texture } of this.entries.values()) texture.destroy(true);
    this.entries.clear();
  }
}
