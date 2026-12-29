/** Blur and blending. Both work on the finished picture of an object, as the last step. */
import "pixi.js/advanced-blend-modes";
import { AlphaFilter, BlurFilter, ColorBlend, ColorBurnBlend, ColorDodgeBlend, ColorMatrixFilter, DarkenBlend, DifferenceBlend, ExclusionBlend, Filter, GlProgram, HardLightBlend, LightenBlend, LuminosityBlend, OverlayBlend, SaturationBlend, SoftLightBlend, Texture, TexturePool, type Container, type FilterSystem, type Renderer, type RenderSurface } from "pixi.js";
import type { BlendMode, SceneNode } from "@/engine/model";

const KERNEL = 9;
/** Standard deviation of the kernel, in samples. */
const SPREAD = 1.97;

/** Blurs by a length on the slide, whatever the zoom is. */
class SceneBlur extends BlurFilter {
  constructor(protected readonly source: Container, private radius: number) {
    super({ strength: 1, quality: 4, kernelSize: KERNEL, resolution: "inherit", antialias: "inherit" });
    // The library asks for the padding before it draws, when the zoom is already known.
    Object.defineProperty(this, "padding", { get: () => Math.ceil(this.deviation * 3) + 1, set: () => undefined });
  }

  /** In pixels of the screen. */
  protected get deviation(): number {
    const { a, b } = this.source.worldTransform;
    return (this.radius / 2) * Math.hypot(a, b);
  }

  setRadius(radius: number): void {
    this.radius = radius;
  }

  protected prepare(): void {
    const strength = this.deviation / SPREAD;
    this.quality = Math.min(8, Math.max(2, Math.ceil(Math.log2(Math.max(1, strength * 2))) + 2));
    this.strength = strength;
  }

  override apply(system: FilterSystem, input: Texture, output: RenderSurface, clear: boolean): void {
    this.prepare();
    super.apply(system, input, output, clear);
  }
}

const VERTEX = `in vec2 aPosition;
out vec2 vTextureCoord;
uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
uniform vec4 uOutputTexture;
void main(void) {
  vec2 position = aPosition * uOutputFrame.zw + uOutputFrame.xy;
  position.x = position.x * (2.0 / uOutputTexture.x) - 1.0;
  position.y = position.y * (2.0 * uOutputTexture.z / uOutputTexture.y) - uOutputTexture.z;
  gl_Position = vec4(position, 0.0, 1.0);
  vTextureCoord = aPosition * (uOutputFrame.zw * uInputSize.zw);
}`;
/** What lies outside of the picture is empty. Leaving it out keeps the edge of the slide from darkening. */
const FRAGMENT = `in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform sampler2D uBehind;
void main(void) {
  finalColor = texture(uBehind, vTextureCoord) * texture(uTexture, vTextureCoord).a;
}`;

/** Shows what is behind an object, blurred. The object itself only gives the shape. */
class GlassFilter extends SceneBlur {
  private readonly cut = new Filter({
    glProgram: GlProgram.from({ vertex: VERTEX, fragment: FRAGMENT, name: "glass" }),
    resources: { uBehind: Texture.EMPTY.source },
  });

  constructor(source: Container, radius: number) {
    super(source, radius);
    this.blendRequired = true;
  }

  override apply(system: FilterSystem, input: Texture, output: RenderSurface, clear: boolean): void {
    const behind = system.activeBackTexture;
    if (!behind) return;
    const blurred = TexturePool.getSameSizeTexture(input);
    super.apply(system, behind, blurred, true);
    this.cut.resources.uBehind = blurred.source;
    this.cut.apply(system, input, output, clear);
    TexturePool.returnTexture(blurred);
  }

  override destroy(): void {
    this.cut.destroy();
    super.destroy();
  }
}

const native = (blendMode: "multiply" | "screen") => () => {
  const filter = new AlphaFilter({ alpha: 1, resolution: "inherit", antialias: "inherit" });
  filter.blendMode = blendMode;
  return filter;
};
const mixed = (make: new () => Filter) => () => {
  const filter = new make();
  filter.resolution = "inherit";
  filter.antialias = "inherit";
  return filter;
};
const BLENDS: Record<Exclude<BlendMode, "normal">, () => Filter> = {
  multiply: native("multiply"), screen: native("screen"), overlay: mixed(OverlayBlend), darken: mixed(DarkenBlend), lighten: mixed(LightenBlend),
  "color-dodge": mixed(ColorDodgeBlend), "color-burn": mixed(ColorBurnBlend), "hard-light": mixed(HardLightBlend), "soft-light": mixed(SoftLightBlend),
  difference: mixed(DifferenceBlend), exclusion: mixed(ExclusionBlend), saturation: mixed(SaturationBlend), color: mixed(ColorBlend), luminosity: mixed(LuminosityBlend),
};

/** The filters for the whole object. */
export function effectFilters(node: Pick<SceneNode, "blur" | "blend">, container: Container): Filter[] {
  const blur = node.blur?.target === "object" && node.blur.radius > 0 ? [new SceneBlur(container, node.blur.radius)] : [];
  return node.blend === "normal" ? blur : [...blur, BLENDS[node.blend]()];
}

/** What an animation adds to an object for a while. */
export class MotionFilters {
  private readonly blur: SceneBlur;
  private readonly tint = new ColorMatrixFilter({ resolution: "inherit", antialias: "inherit" });

  constructor(container: Container) {
    this.blur = new SceneBlur(container, 0);
  }

  /** The ones that are needed right now. */
  at(radius: number, share: number, color: string): Filter[] {
    const filters: Filter[] = [];
    if (share > 0) {
      const s = Math.min(1, share);
      const part = (i: number) => (Number.parseInt(color.slice(i, i + 2), 16) / 255) * s;
      const keep = 1 - s;
      this.tint.matrix = [keep, 0, 0, 0, part(1), 0, keep, 0, 0, part(3), 0, 0, keep, 0, part(5), 0, 0, 0, 1, 0];
      filters.push(this.tint);
    }
    if (radius > 0.05) {
      this.blur.setRadius(radius);
      filters.push(this.blur);
    }
    return filters;
  }

  destroy(): void {
    this.blur.destroy();
    this.tint.destroy();
  }
}

/** For the silhouette of an object that is made of glass. */
export const glassFilter = (container: Container, radius: number): Filter => new GlassFilter(container, radius);

/** Has to be set before every drawing. The detour costs a copy of the whole picture, so it is only taken when needed. */
export function readBehind(renderer: Renderer, needed: boolean): void {
  if ("backBuffer" in renderer) renderer.backBuffer.useBackBuffer = needed;
}

/** These read what has been drawn so far, which takes a detour the others do not need. */
export const readsBehind = (nodes: readonly Pick<SceneNode, "blur" | "blend">[]): boolean =>
  nodes.some((n) => n.blur?.target === "behind" || (n.blend !== "normal" && n.blend !== "multiply" && n.blend !== "screen"));
