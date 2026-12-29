/** Draws a presentation picture by picture into a video file, as fast as the computer can. */
import { usedAssetIds } from "@/engine/commands";
import { filmFrame, planFilm, type Film } from "@/engine/film";
import { GIF_END, gifFrame, gifHeader } from "@/engine/gif";
import { isImageAsset } from "@/engine/media";
import type { PlanaDocument } from "@/engine/model";
import { textsOf } from "@/engine/table";
import { FilmMedia } from "@/renderer/FilmMedia";
import { PlayerRenderer } from "@/renderer/PlayerRenderer";
import { loadFonts } from "@/renderer/text";
import { assetBytes } from "./assets";
import { localSources } from "./player";

export const VIDEO_FORMATS = ["mp4", "webm", "gif"] as const;
export interface VideoOptions {
  format: (typeof VIDEO_FORMATS)[number];
  /** Pixels on the longer side. */
  size: number;
  fps: number;
  quality: "standard" | "high";
  /** Seconds before the next click. */
  pause: number;
  transparent: boolean;
}

export class EncoderMissingError extends Error {
  override name = "EncoderMissingError";
}

const RATE = 48_000;
/** Bits for every pixel of every frame. */
const BITS = { standard: 0.12, high: 0.25 } as const;
/** Bytes that are handed over at once. */
const CHUNK = 4 << 20;

/** Video encoders want even numbers. */
export function videoSize({ width, height }: PlanaDocument["slideSize"], size: number): { width: number; height: number } {
  const scale = size / Math.max(width, height);
  const even = (v: number) => Math.max(2, Math.round((v * scale) / 2) * 2);
  return { width: even(width), height: even(height) };
}

export const planVideo = (doc: PlanaDocument, slideId: string | null, pause: number): Film => planFilm(doc, { pause: pause * 1000, slideId });

/** `write` gets the place in the file as well, because the beginning is completed at the end. Returns how many files were left out, or null when it was stopped. */
export async function renderVideo(
  film: Film, options: VideoOptions, write: (data: Uint8Array, position: number) => Promise<void>, onProgress: (part: number) => void, signal: AbortSignal,
): Promise<number | null> {
  const { doc } = film;
  const gif = options.format === "gif";
  const transparent = options.transparent && options.format === "webm";
  const { width, height } = videoSize(doc.slideSize, options.size);
  const count = Math.max(1, Math.round((film.duration / 1000) * options.fps));
  // GIF counts in hundredths of a second.
  const times = Array.from({ length: count }, (_, i) => (i * 1000) / options.fps);

  const canvas = document.createElement("canvas");
  const renderer = await PlayerRenderer.create(canvas, transparent);
  const media = new FilmMedia(film, times, localSources, gif);
  const output = gif ? null : await open(canvas, options, width, height, transparent, film.cues.length > 0, write);
  try {
    renderer.offline = true;
    renderer.media = media;
    renderer.resize(width, height, 1);
    const images = [...usedAssetIds(doc)].map((id) => {
      const info = doc.assets[id];
      const bytes = assetBytes(id);
      return info && isImageAsset(info) && bytes ? renderer.loadTexture(id, bytes, info.mime) : undefined;
    });
    await Promise.all([loadFonts(Object.values(doc.slides).flatMap((s) => textsOf(s.nodes))), ...images]);

    const reader = gif ? Object.assign(document.createElement("canvas"), { width, height }).getContext("2d", { willReadFrequently: true }) : null;
    let position = 0;
    const append = async (data: Uint8Array) => {
      await write(data, position);
      position += data.length;
    };
    if (gif) await append(gifHeader(width, height));
    let heard = 0;
    let shown = performance.now();
    for (const [i, time] of times.entries()) {
      if (signal.aborted) return null;
      const frame = filmFrame(film, time, transparent);
      if (!frame) break;
      await media.seek(time);
      renderer.draw({ doc, ...frame });
      if (output) {
        await output.picture(i / options.fps, 1 / options.fps);
        // Half a second of sound at a time, so that both stay close together in the file.
        const until = i === count - 1 ? Math.round((count / options.fps) * RATE) : Math.floor(time / 500) * (RATE / 2);
        if (output.sound && until > heard) {
          await output.sound(await media.sound((heard / RATE) * 1000, until - heard));
          heard = until;
        }
      } else if (reader) {
        reader.drawImage(canvas, 0, 0);
        const delay = Math.round(((i + 1) * 100) / options.fps) - Math.round((i * 100) / options.fps);
        await append(gifFrame(reader.getImageData(0, 0, width, height).data, width, height, delay));
      }
      if (performance.now() - shown > 100) {
        shown = performance.now();
        onProgress((i + 1) / count);
        // Lets the progress appear and the cancel button react.
        await new Promise((done) => setTimeout(done));
      }
    }
    if (signal.aborted) return null;
    if (output) await output.finish();
    else await append(GIF_END);
    onProgress(1);
    return media.failed.size;
  } finally {
    renderer.media = null;
    await output?.close();
    await media.dispose();
    renderer.destroy();
  }
}

async function open(canvas: HTMLCanvasElement, options: VideoOptions, width: number, height: number, transparent: boolean, sounds: boolean, write: (data: Uint8Array, position: number) => Promise<void>) {
  const { AudioBufferSource, canEncodeAudio, canEncodeVideo, Mp4OutputFormat, Output, StreamTarget, VideoSample, VideoSampleSource, WebMOutputFormat } = await import("mediabunny");
  const mp4 = options.format === "mp4";
  const bitrate = Math.round(width * height * options.fps * BITS[options.quality]);
  const codec = mp4 ? "avc" : "vp9";
  if (!(await canEncodeVideo(codec, { width, height, bitrate, frameRate: options.fps }))) throw new EncoderMissingError(codec);
  const audio = { codec: mp4 ? "aac" : "opus", bitrate: options.quality === "high" ? 256_000 : 160_000 } as const;
  if (sounds && !(await canEncodeAudio(audio.codec, { numberOfChannels: 2, sampleRate: RATE, bitrate: audio.bitrate }))) throw new EncoderMissingError(audio.codec);

  const target = new StreamTarget(new WritableStream({ write: ({ data, position }) => write(data, position) }), { chunked: true, chunkSize: CHUNK });
  const output = new Output({ format: mp4 ? new Mp4OutputFormat({ fastStart: false }) : new WebMOutputFormat(), target });
  const video = new VideoSampleSource({ codec, bitrate, keyFrameInterval: 2, alpha: transparent ? "keep" : "discard" });
  output.addVideoTrack(video, { frameRate: options.fps });
  const sound = sounds ? new AudioBufferSource(audio) : null;
  if (sound) output.addAudioTrack(sound);
  await output.start();
  let done = false;
  return {
    async picture(timestamp: number, duration: number): Promise<void> {
      // Taken at once, before the canvas is cleared.
      const sample = new VideoSample(canvas, { timestamp, duration });
      await video.add(sample);
      sample.close();
    },
    sound: sound && (async (channels: Float32Array<ArrayBuffer>[]): Promise<void> => {
      const buffer = new AudioBuffer({ length: channels[0]?.length ?? 1, numberOfChannels: 2, sampleRate: RATE });
      channels.forEach((c, i) => buffer.copyToChannel(c, i));
      await sound.add(buffer);
    }),
    async finish(): Promise<void> {
      await output.finalize();
      done = true;
    },
    async close(): Promise<void> {
      if (!done) await output.cancel().catch(console.warn);
    },
  };
}
