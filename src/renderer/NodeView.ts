import { Container, Graphics, Rectangle, Sprite, Text, Texture, type FillGradient } from "pixi.js";
import { toRadians } from "@/engine/geometry";
import { REST, type Pose } from "@/engine/animation";
import type { ImageNode, SceneNode, ShapeNode, TextNode } from "@/engine/model";
import { applyFill, roundedRect, shapePath } from "./paint";
import { FONT_FAMILIES, layoutText } from "./text";
import type { TextureStore } from "./TextureStore";

const MAX_TEXT_TEXTURE = 4096;

/** Displays one scene node. Redraws only when the node itself has changed. */
export class NodeView {
  readonly container = new Container();
  private node: SceneNode | null = null;
  private gradient: FillGradient | null = null;
  private crop: Texture | null = null;
  private resolution = 1;
  private wipe: Graphics | null = null;

  constructor(private readonly textures: TextureStore) {}

  update(node: SceneNode, resolution: number, force = false): void {
    const previous = this.node;
    const rescaled = node.type === "text" && resolution !== this.resolution;
    if (node === previous && !rescaled && !force) return;
    this.node = node;
    this.resolution = resolution;

    const c = this.container;
    c.pivot.set(node.width / 2, node.height / 2);
    c.position.set(node.x + node.width / 2, node.y + node.height / 2);
    c.rotation = toRadians(node.rotation);
    c.alpha = node.opacity;
    c.visible = node.visible;

    const moved = previous !== null && !force && !rescaled && sameContent(previous, node);
    if (moved) return;
    this.clear();
    if (node.type === "shape") this.drawShape(node);
    else if (node.type === "text") this.drawText(node);
    else this.drawImage(node);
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
    this.wipe?.destroy();
    this.wipe = null;
    c.mask = null;
    if (!pose || pose.insetLeft + pose.insetRight + pose.insetTop + pose.insetBottom <= 0) return;
    // Outlines and some glyphs reach over the frame.
    const margin = node.type === "text" ? node.style.fontSize * 0.25 : node.type === "shape" && node.stroke ? node.stroke.width : 0;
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

  private clear(): void {
    for (const child of this.container.removeChildren()) child.destroy();
    this.container.mask = null;
    this.wipe = null;
    this.gradient?.destroy();
    this.gradient = null;
    this.crop?.destroy(false);
    this.crop = null;
  }

  private drawShape(node: ShapeNode): void {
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
    const { lines, height } = layoutText(node);
    const anchor = style.align === "left" ? 0 : style.align === "center" ? 0.5 : 1;
    const limit = MAX_TEXT_TEXTURE / Math.max(node.width, height, 1);
    const text = new Text({
      text: lines.join("\n"),
      resolution: Math.min(this.resolution, limit),
      anchor: { x: anchor, y: 0 },
      style: {
        fontFamily: FONT_FAMILIES[style.fontFamily],
        fontSize: style.fontSize,
        fontWeight: `${style.fontWeight}` as "400",
        fill: style.color,
        align: style.align,
        lineHeight: style.fontSize * style.lineHeight,
        letterSpacing: style.letterSpacing,
        // Room for glyphs that reach outside of their line box.
        padding: Math.ceil(style.fontSize * 0.25),
      },
    });
    text.x = node.width * anchor;
    this.container.addChild(text);
  }

  private drawImage(node: ImageNode): void {
    const { width: w, height: h } = node;
    const texture = this.textures.get(node.assetId);
    const rounded = node.cornerRadii.some((r) => r > 0);
    if (!texture) {
      const g = new Graphics();
      roundedRect(g, w, h, node.cornerRadii);
      g.fill({ color: 0x8068f5, alpha: 0.12 });
      this.container.addChild(g);
      return;
    }
    const sprite = new Sprite(texture);
    if (node.fit === "fill" || w <= 0 || h <= 0) {
      sprite.setSize(w, h);
    } else if (node.fit === "contain") {
      const scale = Math.min(w / texture.width, h / texture.height);
      sprite.scale.set(scale);
      sprite.position.set((w - texture.width * scale) / 2, (h - texture.height * scale) / 2);
    } else {
      const scale = Math.max(w / texture.width, h / texture.height);
      const cw = Math.min(texture.width, w / scale);
      const ch = Math.min(texture.height, h / scale);
      this.crop = new Texture({
        source: texture.source,
        frame: new Rectangle((texture.width - cw) / 2, (texture.height - ch) / 2, cw, ch),
      });
      sprite.texture = this.crop;
      sprite.setSize(w, h);
    }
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
    this.container.destroy();
  }
}

/** True when only position, rotation, opacity or metadata differ. */
function sameContent(a: SceneNode, b: SceneNode): boolean {
  if (a.width !== b.width) return false;
  if (a.type === "text" && b.type === "text") return a.text === b.text && a.style === b.style;
  if (a.height !== b.height) return false;
  if (a.type === "shape" && b.type === "shape")
    return a.shape === b.shape && a.fill === b.fill && a.stroke === b.stroke && a.cornerRadii === b.cornerRadii;
  if (a.type === "image" && b.type === "image")
    return a.assetId === b.assetId && a.fit === b.fit && a.cornerRadii === b.cornerRadii;
  return false;
}
