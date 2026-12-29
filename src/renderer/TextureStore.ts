import { Texture } from "pixi.js";
import type { ImageMime } from "@/engine/model";
import { decodePicture } from "./pictures";

/** GPU textures of the images in the open project, keyed by asset id. */
export class TextureStore {
  private readonly textures = new Map<string, Texture>();

  get(id: string): Texture | undefined {
    return this.textures.get(id);
  }

  /** Returns false when the texture was already there. */
  async load(id: string, bytes: Uint8Array, mime: ImageMime): Promise<boolean> {
    if (this.textures.has(id)) return false;
    const bitmap = await decodePicture(bytes, mime);
    if (this.textures.has(id)) {
      bitmap.close();
      return false;
    }
    const texture = Texture.from(bitmap, true);
    texture.source.autoGenerateMipmaps = true;
    texture.source.scaleMode = "linear";
    this.textures.set(id, texture);
    return true;
  }

  clear(): void {
    for (const texture of this.textures.values()) {
      const resource: unknown = texture.source.resource;
      texture.destroy(true);
      if (resource instanceof ImageBitmap) resource.close();
    }
    this.textures.clear();
  }
}
