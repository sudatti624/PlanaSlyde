/** Plays the video, audio and moving pictures of a presentation. Every new picture asks for one frame. */
import { CanvasSource, Texture, VideoSource } from "pixi.js";
import type { Poses } from "@/engine/animation";
import { isMediaAsset, isMediaNode, mayMove } from "@/engine/media";
import type { AudioNode, ImageMime, MediaAsset, PlanaDocument, Slide, VideoNode } from "@/engine/model";

export interface MediaSources {
  urlOf(info: MediaAsset): string;
  bytesOf(id: string): Uint8Array | undefined;
  /** Plays without sound. */
  muted?: boolean;
}

/** State of one object. The time is in milliseconds. */
export interface ClipState { state: "waiting" | "playing" | "paused" | "ended"; time: number }

export type MediaState = "none" | "paused" | "playing";

/** Longest fade of the sound when a slide is left. */
const FADE = 600;
const FADE_STEP = 30;
/** Browsers show very short frames of pictures for this long. */
const SHORTEST_FRAME = 20;
const DEFAULT_FRAME = 100;
/** Two windows may differ by this much before the picture jumps. */
const TOLERANCE = 400;

const quietly = (e: unknown) => console.warn("Playback failed", e);

/** A video or audio object. */
class Clip {
  /** Set while the video has a picture of its own to show. */
  texture: Texture | null = null;
  state: ClipState["state"] = "waiting";
  private readonly player: HTMLVideoElement | HTMLAudioElement;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private fading: ReturnType<typeof setInterval> | undefined;
  private disposed = false;

  constructor(readonly slideId: string, readonly node: VideoNode | AudioNode, url: string, muted: boolean, private readonly onFrame: () => void, private readonly onChange: () => void) {
    const player = document.createElement(node.type);
    this.player = player;
    player.crossOrigin = "anonymous";
    player.preload = "auto";
    player.muted = muted;
    const { loop, from, to } = node.playback;
    // Without a gap. Parts are repeated by `reachEnd`.
    player.loop = loop && from === 0 && to === null;
    player.addEventListener("ended", () => this.reachEnd());
    player.addEventListener("playing", () => this.watchEnd());
    player.src = url;
    this.rewind();
    if (player instanceof HTMLVideoElement) player.requestVideoFrameCallback(this.showFrame);
  }

  private rewind(): void {
    const from = this.node.playback.from / 1000;
    if (this.player.currentTime !== from) this.player.currentTime = from;
  }

  play(): void {
    this.stopFading();
    if (this.state === "ended") this.rewind();
    this.state = "playing";
    this.player.play().catch((e: unknown) => {
      // Pausing right after the start also ends here.
      if (this.state !== "playing" || this.disposed) return;
      quietly(e);
      this.state = "paused";
      this.onChange();
    });
    this.onChange();
  }

  pause(): void {
    if (this.state !== "playing") return;
    this.state = "paused";
    this.stopFading();
    this.player.pause();
    clearTimeout(this.timer);
    this.onChange();
  }

  /** Back to the state before the start. */
  reset(): void {
    if (this.state === "waiting") return;
    this.state = "waiting";
    this.stopFading();
    this.player.pause();
    clearTimeout(this.timer);
    this.dropTexture();
    this.rewind();
    this.onChange();
  }

  get time(): number {
    return Math.round(this.player.currentTime * 1000);
  }

  /** Follows the same object in another window. `late`: milliseconds since it was in this state. */
  match(other: ClipState, late: number): void {
    const time = other.state === "playing" && !this.node.playback.loop ? other.time + late : other.time;
    const seek = () => void (this.player.currentTime = time / 1000);
    if (other.state === "waiting") return this.reset();
    if (other.state === "playing") {
      const started = this.state !== "playing";
      if (started) this.play();
      if (Math.abs(this.time - time) > TOLERANCE && (started || !this.node.playback.loop)) seek();
      return;
    }
    // Reaches the end by itself.
    if (other.state === "ended" && this.state === "playing") return;
    if (other.state === "paused") this.pause();
    if (this.state === other.state) return;
    this.state = other.state;
    seek();
    this.onChange();
  }

  /** Lets the sound go within some milliseconds. The picture goes on until then. */
  fade(duration: number): void {
    if (this.state !== "playing") return;
    const steps = Math.max(1, Math.round(Math.min(duration, FADE) / FADE_STEP));
    const start = this.player.volume;
    let step = 0;
    clearInterval(this.fading);
    this.fading = setInterval(() => {
      step++;
      this.player.volume = start * Math.max(0, 1 - step / steps);
      if (step >= steps) clearInterval(this.fading);
    }, FADE_STEP);
  }

  private stopFading(): void {
    clearInterval(this.fading);
    this.player.volume = this.node.playback.volume;
  }

  /** The end of a part comes without an event. */
  private watchEnd(): void {
    clearTimeout(this.timer);
    const { to } = this.node.playback;
    if (to === null || this.state !== "playing") return;
    const rest = to - this.player.currentTime * 1000;
    if (rest <= 10) this.reachEnd();
    else this.timer = setTimeout(() => this.watchEnd(), rest);
  }

  private reachEnd(): void {
    if (this.state !== "playing") return;
    if (this.node.playback.loop) {
      this.rewind();
      // After the last frame the player has stopped by itself. Otherwise "playing" may not come again.
      if (this.player.paused) this.player.play().catch(quietly);
      else {
        const { from, to } = this.node.playback;
        if (to !== null) this.timer = setTimeout(() => this.watchEnd(), to - from);
      }
      return;
    }
    this.state = "ended";
    this.player.pause();
    // Busy computers notice the end late.
    const { to } = this.node.playback;
    if (to !== null && this.time > to) this.player.currentTime = to / 1000;
    this.onChange();
  }

  private readonly showFrame = (): void => {
    const { player } = this;
    if (this.disposed || !(player instanceof HTMLVideoElement)) return;
    player.requestVideoFrameCallback(this.showFrame);
    // Until the start, the poster stands for the video.
    if (this.state === "waiting") return;
    if (this.texture) this.texture.source.update();
    else this.texture = new Texture({ source: new VideoSource({ resource: player, autoLoad: false, autoPlay: false, autoUpdate: false }) });
    this.onFrame();
  };

  private dropTexture(): void {
    const { texture } = this;
    this.texture = null;
    if (texture) release(texture);
  }

  dispose(): void {
    this.disposed = true;
    clearTimeout(this.timer);
    clearInterval(this.fading);
    this.state = "waiting";
    this.player.pause();
    this.dropTexture();
    // Gives the decoder back at once.
    this.player.removeAttribute("src");
    this.player.load();
  }
}

/** A frame that is still on its way may use the texture. */
const release = (texture: Texture) => void setTimeout(() => {
  const { source } = texture;
  texture.destroy();
  // Destroying a video source would also reload the player, which may already have another purpose.
  if (source instanceof VideoSource) source.unload();
  else source.destroy();
}, 200);

/** A GIF, or a PNG or WebP with several frames. */
class MovingPicture {
  texture: Texture | null = null;
  private run = 0;

  constructor(readonly slideId: string, readonly nodeId: string, private readonly bytes: Uint8Array, private readonly mime: ImageMime, private readonly onFrame: () => void) {}

  start(): void {
    if (this.run === 0) this.play(++generation).catch(quietly);
  }

  stop(): void {
    this.run = 0;
    const { texture } = this;
    this.texture = null;
    if (texture) release(texture);
  }

  private async play(run: number): Promise<void> {
    this.run = run;
    const decoder = new ImageDecoder({ data: this.bytes as Uint8Array<ArrayBuffer>, type: this.mime });
    try {
      // Without the list, the first track is not known yet.
      await decoder.tracks.ready;
      await decoder.completed;
      const track = decoder.tracks.selectedTrack;
      if (!track || track.frameCount < 2) return;
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d");
      let due = performance.now();
      for (let round = 0; round <= track.repetitionCount; round++)
        for (let frameIndex = 0; frameIndex < track.frameCount; frameIndex++) {
          const { image } = await decoder.decode({ frameIndex });
          const wait = due - performance.now();
          if (wait > 0) await new Promise((done) => setTimeout(done, wait));
          if (this.run !== run || !context) return image.close();
          if (canvas.width !== image.displayWidth || canvas.height !== image.displayHeight) Object.assign(canvas, { width: image.displayWidth, height: image.displayHeight });
          context.clearRect(0, 0, canvas.width, canvas.height);
          context.drawImage(image, 0, 0);
          const duration = (image.duration ?? 0) / 1000;
          image.close();
          if (this.texture) this.texture.source.update();
          else this.texture = new Texture({ source: new CanvasSource({ resource: canvas }) });
          this.onFrame();
          // Late frames move the rest, instead of rushing through it.
          due = Math.max(due, performance.now() - DEFAULT_FRAME) + (duration < SHORTEST_FRAME ? DEFAULT_FRAME : duration);
        }
    } finally {
      decoder.close();
    }
  }
}
let generation = 0;

export class MediaStage {
  private readonly clips = new Map<string, Clip>();
  private readonly pictures = new Map<string, MovingPicture>();
  private slide: Slide | null = null;
  /** Asks for a frame. */
  onFrame: () => void = () => undefined;
  /** Something has started, stopped or ended. */
  onChange: () => void = () => undefined;

  constructor(private readonly doc: PlanaDocument, private readonly sources: MediaSources) {}

  /** Makes a slide the current one, and gets the slides that may follow ready. */
  enter(slideId: string, following: readonly string[]): void {
    const wanted = new Set([slideId, ...following]);
    this.slide = this.doc.slides[slideId] ?? null;
    for (const [id, clip] of this.clips) {
      const carried = clip.node.type === "audio" && clip.node.across && clip.state === "playing";
      if (carried) continue;
      if (wanted.has(clip.slideId)) clip.reset();
      else {
        clip.dispose();
        this.clips.delete(id);
      }
    }
    for (const [id, picture] of this.pictures) {
      picture.stop();
      if (!wanted.has(picture.slideId)) this.pictures.delete(id);
    }
    for (const id of wanted) this.prepare(id);
  }

  private prepare(slideId: string): void {
    for (const n of this.doc.slides[slideId]?.nodes ?? []) {
      if (!n.visible) continue;
      const info = "assetId" in n ? this.doc.assets[n.assetId] : undefined;
      if (!info) continue;
      if (isMediaNode(n) && isMediaAsset(info)) {
        if (!this.clips.has(n.id)) this.clips.set(n.id, new Clip(slideId, n, this.sources.urlOf(info), this.sources.muted ?? false, () => this.onFrame(), () => this.onChange()));
      } else if (n.type === "image" && !isMediaAsset(info) && !this.pictures.has(n.id) && "ImageDecoder" in window) {
        const bytes = this.sources.bytesOf(info.id);
        if (bytes && mayMove(bytes, info.mime)) this.pictures.set(n.id, new MovingPicture(slideId, n.id, bytes, info.mime, () => this.onFrame()));
      }
    }
  }

  /** Starts what has appeared and stops what has gone, as the animations tell. */
  sync(poses: Poses): void {
    const slideId = this.slide?.id;
    const seen = (id: string) => poses.get(id)?.visible !== false;
    for (const [id, clip] of this.clips) {
      if (clip.slideId !== slideId) continue;
      if (!seen(id)) clip.reset();
      else if (clip.state === "waiting" && clip.node.playback.start === "auto") clip.play();
    }
    for (const [id, picture] of this.pictures) {
      if (picture.slideId !== slideId) continue;
      if (seen(id)) picture.start();
      else picture.stop();
    }
  }

  /** The current slide is about to go. */
  leave(duration: number): void {
    for (const clip of this.clips.values()) if (!(clip.node.type === "audio" && clip.node.across)) clip.fade(duration);
  }

  /** Silences everything, e.g. at the end. */
  stop(): void {
    for (const clip of this.clips.values()) clip.reset();
    for (const picture of this.pictures.values()) picture.stop();
  }

  texture = (nodeId: string): Texture | null => this.clips.get(nodeId)?.texture ?? this.pictures.get(nodeId)?.texture ?? null;

  toggle(nodeId: string): void {
    const clip = this.clips.get(nodeId);
    if (clip?.state === "playing") clip.pause();
    else clip?.play();
  }

  /** Pauses everything, or goes on with it. Starts the first object if nothing has been played. */
  toggleAll(poses: Poses): void {
    const present = this.present();
    const playing = present.filter((c) => c.state === "playing");
    if (playing.length > 0) return playing.forEach((c) => c.pause());
    const paused = present.filter((c) => c.state === "paused");
    if (paused.length > 0) return paused.forEach((c) => c.play());
    present.find((c) => poses.get(c.node.id)?.visible !== false)?.play();
  }

  /** For another window that shows the same. */
  get states(): Record<string, ClipState> {
    return Object.fromEntries(this.present().map((c) => [c.node.id, { state: c.state, time: c.time }]));
  }

  match(states: Readonly<Record<string, ClipState>>, late: number): void {
    for (const [id, state] of Object.entries(states)) this.clips.get(id)?.match(state, late);
  }

  /** What belongs to this slide or is still heard on it. */
  private present = () => [...this.clips.values()].filter((c) => c.slideId === this.slide?.id || c.state === "playing" || c.state === "paused");

  get state(): MediaState {
    const present = this.present();
    return present.length === 0 ? "none" : present.some((c) => c.state === "playing") ? "playing" : "paused";
  }

  dispose(): void {
    this.onFrame = this.onChange = () => undefined;
    for (const clip of this.clips.values()) clip.dispose();
    for (const picture of this.pictures.values()) picture.stop();
    this.clips.clear();
    this.pictures.clear();
  }
}
