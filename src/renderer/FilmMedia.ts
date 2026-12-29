/** Pictures and sounds of video and audio for exact moments, instead of playing them. */
import { ALL_FORMATS, AudioBufferSink, CustomSource, Input, VideoSampleSink, type VideoSample, type WrappedAudioBuffer } from "mediabunny";
import { CanvasSource, Texture } from "pixi.js";
import { loudness, mixSound, sourceTime, type Cue, type Film } from "@/engine/film";
import { isMediaAsset, mayMove } from "@/engine/media";
import type { ImageNode, MediaAsset } from "@/engine/model";
import type { MediaSources } from "./MediaStage";

const RATE = 48_000;
/** The backend answers with at most 2 MB. */
const PART = 2 << 20;

/** Reads a stored file piece by piece. */
function open(url: string, info: MediaAsset): Input {
  return new Input({
    formats: ALL_FORMATS,
    source: new CustomSource({
      getSize: () => info.byteLength,
      prefetchProfile: "fileSystem",
      read: async (start, end) => {
        const out = new Uint8Array(end - start);
        for (let at = start; at < end; ) {
          const response = await fetch(url, { headers: { Range: `bytes=${at}-${Math.min(end, at + PART) - 1}` } });
          const part = new Uint8Array(await response.arrayBuffer());
          if (!response.ok || part.length === 0) throw new Error(`Reading failed (${response.status})`);
          out.set(response.status === 206 ? part.subarray(0, end - at) : part.subarray(at, end), at - start);
          at += response.status === 206 ? part.length : end - at;
        }
        return out;
      },
    }),
  });
}

/** Draws into a canvas that serves as a texture. */
class Screen {
  private readonly canvas = document.createElement("canvas");
  private readonly context = this.canvas.getContext("2d");
  private shown: Texture | null = null;

  show(width: number, height: number, draw: (context: CanvasRenderingContext2D) => void): void {
    if (!this.context) return;
    if (this.canvas.width !== width || this.canvas.height !== height) {
      Object.assign(this.canvas, { width, height });
      this.dispose();
    }
    this.context.clearRect(0, 0, width, height);
    draw(this.context);
    if (this.shown) this.shown.source.update();
    else this.shown = new Texture({ source: new CanvasSource({ resource: this.canvas }) });
  }

  get texture(): Texture | null {
    return this.shown;
  }

  dispose(): void {
    this.shown?.destroy(true);
    this.shown = null;
  }
}

class FilmClip {
  private readonly screen = new Screen();
  private samples: AsyncGenerator<VideoSample | null, void, unknown> | null = null;
  private input: Input | null = null;
  private sounds: AsyncGenerator<WrappedAudioBuffer, void, unknown> | null = null;
  private sink: AudioBufferSink | null = null;
  /** Decoded sound around the current place. Times in seconds. */
  private window: { start: number; rate: number; channels: Float32Array[]; done: boolean } | null = null;
  private visible = false;

  private constructor(readonly cue: Cue) {}

  static async create(cue: Cue, url: string, info: MediaAsset, frames: readonly number[], silent: boolean): Promise<FilmClip> {
    const clip = new FilmClip(cue);
    const input = (clip.input = open(url, info));
    if (cue.node.type === "video") {
      const track = await input.getPrimaryVideoTrack();
      if (!track || !(await track.canDecode())) throw new Error("The video cannot be decoded");
      const times = frames.flatMap((t) => {
        const source = sourceTime(cue, t);
        return source === null ? [] : [source / 1000];
      });
      clip.samples = new VideoSampleSink(track).samplesAtTimestamps(times);
    }
    const track = silent ? null : await input.getPrimaryAudioTrack();
    if (track && (await track.canDecode())) clip.sink = new AudioBufferSink(track);
    return clip;
  }

  /** Has to be called for every frame in turn. */
  async seek(time: number): Promise<void> {
    this.visible = false;
    if (!this.samples || sourceTime(this.cue, time) === null) return;
    const { value: sample } = await this.samples.next();
    // Without a picture for this moment, the last one stays.
    if (sample) {
      this.screen.show(sample.displayWidth, sample.displayHeight, (context) => sample.draw(context, 0, 0, sample.displayWidth, sample.displayHeight));
      sample.close();
    }
    this.visible = true;
  }

  get texture(): Texture | null {
    return this.visible ? this.screen.texture : null;
  }

  /** Adds the sound between two moments. In milliseconds. */
  async mix(out: readonly Float32Array[], time: number): Promise<void> {
    const { cue, sink } = this;
    const samples = out[0]?.length ?? 0;
    const end = Math.min(cue.stop, time + (samples / RATE) * 1000);
    if (!sink || end <= cue.start || time >= cue.stop) return;
    for (let at = Math.max(time, cue.start); at < end - 1e-6; ) {
      const passed = at - cue.start;
      const round = cue.node.playback.loop ? Math.floor((passed + 1e-6) / cue.length) : 0;
      // Up to the end of this round.
      const until = Math.min(end, cue.start + (round + 1) * cue.length);
      const source = (cue.from + Math.max(0, passed - round * cue.length)) / 1000;
      const first = Math.round(((at - time) / 1000) * RATE);
      const last = Math.min(samples, Math.round(((until - time) / 1000) * RATE));
      if (last > first) {
        const window = await this.load(sink, source, source + (last - first) / RATE);
        const begin = at / 1000;
        if (window) mixSound(out.map((c) => c.subarray(first, last)), RATE, begin, window.channels, window.rate, window.start, source, (t) => loudness(cue, t * 1000));
      }
      at = until;
    }
  }

  private async load(sink: AudioBufferSink, from: number, to: number): Promise<FilmClip["window"]> {
    const MARGIN = 0.01;
    let window = this.window;
    if (!window || from < window.start - 1e-3) {
      await this.sounds?.return();
      this.sounds = sink.buffers(Math.max(0, from - MARGIN));
      window = this.window = null;
    }
    while (!window || (!window.done && window.start + (window.channels[0]?.length ?? 0) / window.rate < to + MARGIN)) {
      const next = await this.sounds?.next();
      if (!next || next.done) {
        if (!window) return null;
        window.done = true;
        break;
      }
      const { buffer, timestamp } = next.value;
      if (!window) this.window = window = { start: timestamp, rate: buffer.sampleRate, channels: [], done: false };
      // The part before `from` is no longer needed.
      const drop = Math.max(0, Math.min(window.channels[0]?.length ?? 0, Math.floor((from - MARGIN - window.start) * window.rate)));
      const offset = Math.max(0, Math.round((timestamp - window.start) * window.rate) - drop);
      const { rate, channels: old, start }: { rate: number; channels: Float32Array[]; start: number } = window;
      window.channels = Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, c) => {
        const merged = new Float32Array(offset + buffer.length);
        merged.set((old[c] ?? new Float32Array()).subarray(drop, drop + offset));
        merged.set(buffer.getChannelData(c), offset);
        return merged;
      });
      window.start = start + drop / rate;
    }
    return window;
  }

  async dispose(): Promise<void> {
    await this.samples?.return();
    await this.sounds?.return();
    this.input?.dispose();
    this.screen.dispose();
  }
}

/** A GIF, or a PNG or WebP with several frames. It moves from the beginning of its slide. */
class FilmPicture {
  private readonly screen = new Screen();
  private index = -1;
  private next = 0;
  private round = 0;
  /** Milliseconds from the start until this picture is over. */
  private until = 0;

  constructor(private readonly decoder: ImageDecoder, private readonly count: number, private readonly rounds: number) {}

  async seek(time: number): Promise<void> {
    while (time >= this.until && this.round <= this.rounds) {
      const { image } = await this.decoder.decode({ frameIndex: this.next });
      const duration = (image.duration ?? 0) / 1000;
      // Like browsers do.
      this.until += duration < 20 ? 100 : duration;
      this.index = this.next;
      this.next++;
      if (this.next >= this.count) {
        this.next = 0;
        this.round++;
      }
      if (time < this.until || this.round > this.rounds) this.screen.show(image.displayWidth, image.displayHeight, (context) => context.drawImage(image, 0, 0));
      image.close();
    }
  }

  get texture(): Texture | null {
    return this.index < 0 ? null : this.screen.texture;
  }

  dispose(): void {
    this.decoder.close();
    this.screen.dispose();
  }
}

export class FilmMedia {
  private readonly clips = new Map<Cue, Promise<FilmClip | null>>();
  private readonly pictures = new Map<string, FilmPicture | null>();
  private current: FilmClip[] = [];
  /** Files that could not be read. */
  readonly failed = new Set<string>();

  constructor(private readonly film: Film, private readonly frames: readonly number[], private readonly sources: MediaSources, private readonly silent: boolean) {}

  private clip(cue: Cue): Promise<FilmClip | null> {
    let clip = this.clips.get(cue);
    if (!clip) {
      const info = this.film.doc.assets[cue.node.assetId];
      clip = info && isMediaAsset(info)
        ? FilmClip.create(cue, this.sources.urlOf(info), info, this.frames, this.silent).catch((e: unknown) => {
            console.warn(`${info.name} is left out`, e);
            this.failed.add(info.id);
            return null;
          })
        : Promise.resolve(null);
      this.clips.set(cue, clip);
    }
    return clip;
  }

  /** Gets everything ready that is seen at a moment. The moments have to be the ones from the constructor, in turn. */
  async seek(time: number): Promise<void> {
    this.current = [];
    for (const cue of this.film.cues) {
      const over = time >= Math.max(cue.gone, cue.stop);
      if (over && this.clips.has(cue)) {
        // Sound is mixed later than pictures are drawn.
        if (time > Math.max(cue.gone, cue.stop) + 2000) {
          void this.clips.get(cue)?.then((c) => c?.dispose());
          this.clips.delete(cue);
        }
      } else if (!over && time >= cue.start && cue.node.type === "video") {
        const clip = await this.clip(cue);
        await clip?.seek(time);
        if (clip) this.current.push(clip);
      }
    }
    const scene = this.film.scenes.find((s) => time < s.next);
    for (const n of (scene && this.film.doc.slides[scene.slideId]?.nodes) ?? []) if (n.type === "image" && n.visible && scene) await (await this.picture(n))?.seek(time - scene.start);
  }

  private async picture(n: ImageNode): Promise<FilmPicture | null> {
    const known = this.pictures.get(n.id);
    if (known !== undefined) return known;
    this.pictures.set(n.id, null);
    const info = this.film.doc.assets[n.assetId];
    const bytes = this.sources.bytesOf(n.assetId);
    if (!info || isMediaAsset(info) || !bytes || !mayMove(bytes, info.mime) || !("ImageDecoder" in window)) return null;
    const decoder = new ImageDecoder({ data: bytes as Uint8Array<ArrayBuffer>, type: info.mime });
    try {
      await decoder.tracks.ready;
      await decoder.completed;
      const track = decoder.tracks.selectedTrack;
      if (track && track.frameCount > 1) {
        const picture = new FilmPicture(decoder, track.frameCount, track.repetitionCount);
        this.pictures.set(n.id, picture);
        return picture;
      }
    } catch (e) {
      console.warn(e);
    }
    decoder.close();
    return null;
  }

  texture = (nodeId: string): Texture | null => this.current.find((c) => c.cue.node.id === nodeId)?.texture ?? this.pictures.get(nodeId)?.texture ?? null;

  /** Two channels, from `time` on. Has to be called without gaps. */
  async sound(time: number, samples: number): Promise<Float32Array<ArrayBuffer>[]> {
    const out = [new Float32Array(samples), new Float32Array(samples)];
    for (const cue of this.film.cues) if (cue.start < time + (samples / RATE) * 1000 && cue.stop > time) await (await this.clip(cue))?.mix(out, time);
    // Several sounds together can be too loud.
    for (const channel of out) for (let i = 0; i < samples; i++) channel[i] = Math.max(-1, Math.min(1, channel[i] ?? 0));
    return out;
  }

  async dispose(): Promise<void> {
    for (const clip of this.clips.values()) await (await clip)?.dispose().catch(console.warn);
    for (const picture of this.pictures.values()) picture?.dispose();
    this.clips.clear();
    this.pictures.clear();
  }
}
