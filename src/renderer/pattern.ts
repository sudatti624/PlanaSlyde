import { CanvasSource, Texture, TilingSprite } from "pixi.js";
import { clamp } from "@/engine/geometry";
import { patternThickness } from "@/engine/pattern";
import type { SlidePattern } from "@/engine/model";

/** Pixels per tile: enough for the zoom, and a power of two so that it can be scaled down cleanly. */
const tileSize = (spacing: number, resolution: number) => 2 ** clamp(Math.ceil(Math.log2(spacing * resolution)), 5, 9);

/** Dots or squared paper as one small repeated picture, however large the slide is. */
export class PatternView {
  readonly sprite = new TilingSprite({ texture: Texture.EMPTY });
  private texture: Texture | null = null;
  private key = "";

  update(pattern: SlidePattern, width: number, height: number, resolution: number): void {
    const { sprite } = this;
    sprite.visible = pattern.type !== "none";
    if (pattern.type === "none") return;
    const { type, spacing } = pattern;
    const pixels = tileSize(spacing, resolution);
    const key = `${type}:${spacing}:${pixels}`;
    if (key !== this.key) {
      this.key = key;
      const previous = this.texture;
      this.texture = createTile(type, spacing, pixels);
      sprite.texture = this.texture;
      previous?.destroy(true);
    }
    sprite.setSize(width, height);
    sprite.tileScale.set(spacing / pixels);
    // The same margin on both sides.
    sprite.tilePosition.set((width % spacing) / 2, (height % spacing) / 2);
    sprite.tint = pattern.color;
    sprite.alpha = pattern.opacity;
  }

  destroy(): void {
    this.texture?.destroy(true);
    this.texture = null;
  }
}

function createTile(type: "dots" | "grid", spacing: number, pixels: number): Texture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = pixels;
  const context = canvas.getContext("2d");
  if (context) {
    const scale = pixels / spacing;
    const middle = pixels / 2;
    const thickness = patternThickness({ type, spacing }) * scale;
    context.fillStyle = "#ffffff";
    if (type === "dots") {
      context.beginPath();
      context.arc(middle, middle, thickness / 2, 0, Math.PI * 2);
      context.fill();
    } else {
      context.fillRect(middle - thickness / 2, 0, thickness, pixels);
      context.fillRect(0, middle - thickness / 2, pixels, thickness);
    }
  }
  return new Texture({ source: new CanvasSource({ resource: canvas, autoGenerateMipmaps: true, addressMode: "repeat", scaleMode: "linear" }) });
}
