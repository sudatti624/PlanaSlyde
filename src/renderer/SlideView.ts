import { Container, Graphics, type FillGradient, type Texture } from "pixi.js";
import type { Poses } from "@/engine/animation";
import { boundsOf, rectsIntersect, type Rect } from "@/engine/geometry";
import type { Paint, Slide } from "@/engine/model";
import { NodeView } from "./NodeView";
import { PatternView } from "./pattern";
import { applyFill } from "./paint";
import type { TextureStore } from "./TextureStore";

export interface Size { width: number; height: number }

/** Displays one slide in slide coordinates. Shared by the editor and the thumbnails. */
export class SlideView {
  readonly container = new Container();
  private readonly background = new Graphics();
  private readonly pattern = new PatternView();
  private readonly layer = new Container();
  private readonly views = new Map<string, NodeView>();
  private gradient: FillGradient | null = null;
  private paint: Paint | null = null;
  private posed = false;
  private size: Size = { width: 0, height: 0 };

  /** `editing` also shows what the audience does not see. `bare` leaves out the background. */
  constructor(private readonly textures: TextureStore, private readonly editing = false, bare = false) {
    this.background.visible = !bare;
    this.pattern.sprite.renderable = !bare;
    this.container.addChild(this.background, this.pattern.sprite, this.layer);
  }

  update(slide: Slide, size: Size, resolution: number, options: { hiddenNodeId?: string | null; force?: boolean; visible?: Rect; live?: ((nodeId: string) => Texture | null) | undefined } = {}): void {
    if (slide.background !== this.paint || size.width !== this.size.width || size.height !== this.size.height) {
      this.paint = slide.background;
      this.size = size;
      const { width: w, height: h } = size;
      // An opaque sheet below the paint. It is split along the other diagonal, so that the
      // canvas never shines through between the two triangles of the rectangle.
      const { background } = slide;
      const sheet = background.type === "solid" ? background.color : background.stops[Math.floor(background.stops.length / 2)]?.color;
      this.background.clear().poly([w, 0, w, h, 0, h, 0, 0]).fill((background.opacity === 1 && sheet) || "#ffffff");
      this.background.rect(0, 0, w, h);
      this.gradient?.destroy();
      this.gradient = applyFill(this.background, slide.background);
    }
    this.pattern.update(slide.pattern, size.width, size.height, resolution);
    const remaining = new Set(this.views.keys());
    slide.nodes.forEach((node, index) => {
      remaining.delete(node.id);
      let view = this.views.get(node.id);
      if (!view) {
        view = new NodeView(this.textures, this.editing);
        this.views.set(node.id, view);
      }
      // Text out of sight stays coarse. Sharp pictures of everything would take gigabytes.
      const seen = (node.type !== "text" && node.type !== "table" && node.type !== "chart") || !options.visible || rectsIntersect(boundsOf(node), options.visible);
      view.update(node, seen ? resolution : Math.min(resolution, 1), options.force, options.live?.(node.id));
      if (node.id === options.hiddenNodeId) view.container.visible = false;
      else view.container.visible = node.visible && (this.editing || node.type !== "audio" || !node.hidden);
      if (this.layer.children[index] !== view.container) this.layer.addChildAt(view.container, Math.min(index, this.layer.children.length));
    });
    for (const id of remaining) {
      this.views.get(id)?.destroy();
      this.views.delete(id);
    }
  }

  /** Shows a moment of the animations. Has to follow every update. Null shows the design. */
  pose(poses: Poses | null): void {
    if (!poses && !this.posed) return;
    this.posed = poses !== null;
    for (const [id, view] of this.views) view.pose(poses?.get(id) ?? null);
  }

  destroy(): void {
    for (const view of this.views.values()) view.destroy();
    this.views.clear();
    this.gradient?.destroy();
    this.pattern.destroy();
    this.container.destroy({ children: true });
  }
}
