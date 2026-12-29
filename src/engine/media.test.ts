import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as cmd from "./commands";
import { createAudio, createDocument, createImage, createVideo } from "./factory";
import { sniffImageType } from "./imageType";
import { DEFAULT_PLAYBACK, mayMove, sniffMediaType, trim } from "./media";
import type { ImageAsset, MediaAsset } from "./model";
import { assetPath, deserializeDocument, DocumentFormatError, mediaPaths, serializeDocument } from "./serialize";

const file = (name: string) => new Uint8Array(readFileSync(`e2e/media/${name}`));
const bytes = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));

describe("formats", () => {
  it("knows files by their content", () => {
    expect(["colors.mp4", "colors.webm", "tone.mp3"].map((f) => sniffMediaType(file(f)))).toEqual(["video/mp4", "video/webm", "audio/mpeg"]);
    expect(sniffImageType(file("colors.gif"))).toBe("image/gif");
    expect(sniffMediaType(bytes("\0\0\0\x20ftypM4A \0\0"))).toBe("audio/mp4");
    expect(sniffMediaType(bytes("RIFF\0\0\0\0WAVEfmt "))).toBe("audio/wav");
    expect(sniffMediaType(bytes("\xff\xfb\x90\0"))).toBe("audio/mpeg");
  });
  it("refuses everything else", () => {
    // Pictures, Matroska, AAC without a container, nothing at all.
    for (const other of ["\xff\xd8\xff\xe0", "\x89PNG\r\n\x1a\n", "RIFF\0\0\0\0WEBP", "\x1a\x45\xdf\xa3\x01matroska", "\xff\xf1\x50\x80", ""]) expect(sniffMediaType(bytes(other)), other).toBeNull();
  });
  it("tells moving pictures from still ones", () => {
    const png = (...types: string[]) => bytes(`\x89PNG\r\n\x1a\n${types.map((t) => `\0\0\0\x01${t}x\0\0\0\0`).join("")}`);
    expect(mayMove(png("IHDR", "acTL", "IDAT"), "image/png")).toBe(true);
    expect(mayMove(png("IHDR", "IDAT", "acTL"), "image/png")).toBe(false);
    expect(mayMove(bytes("\x89PNG\r\n\x1a\n\xff\xff\xff\xffIHDR"), "image/png")).toBe(false);
    expect(mayMove(bytes("RIFF\0\0\0\0WEBPVP8X\x0a\0\0\0\x02"), "image/webp")).toBe(true);
    expect(mayMove(bytes("RIFF\0\0\0\0WEBPVP8 \x0a\0\0\0\x02"), "image/webp")).toBe(false);
  });
});

it("keeps the part to play in order and inside of the file", () => {
  const p = { ...DEFAULT_PLAYBACK };
  expect(trim(p, { from: 2000 }, 5000)).toMatchObject({ from: 2000, to: null });
  expect(trim(p, { from: 9000 }, 5000).from).toBe(4900);
  expect(trim(p, { from: -5 }, 5000).from).toBe(0);
  expect(trim({ ...p, from: 2000 }, { to: 1000 }, 5000).to).toBe(2100);
  expect(trim({ ...p, to: 3000 }, { to: 5000 }, 5000).to).toBeNull();
  expect(trim({ ...p, to: 3000 }, { from: 4000 }, 5000)).toMatchObject({ from: 2900, to: 3000 });
});

describe("storage", () => {
  const media = (id: string, mime: MediaAsset["mime"]): MediaAsset => ({ id: id.repeat(64), mime, name: "m", byteLength: 9, width: mime.startsWith("video") ? 320 : 0, height: mime.startsWith("video") ? 180 : 0, duration: 3000 });
  const film = media("a", "video/mp4");
  const sound = media("b", "audio/mpeg");
  const poster: ImageAsset = { id: "c".repeat(64), mime: "image/webp", name: "p", byteLength: 2, width: 320, height: 180 };
  const rect = { x: 0, y: 0, width: 320, height: 180 };
  const data = new Map([[poster.id, new Uint8Array([1, 2])]]);
  function project() {
    const doc = createDocument("Test", "S1");
    const nodes = [createVideo(film, poster, rect), createAudio(sound, rect)];
    return cmd.addNodes([film, sound, poster].reduce(cmd.addAsset, doc), doc.slideOrder[0] as string, nodes);
  }

  it("names video and audio, but carries only pictures", () => {
    const doc = project();
    const files = serializeDocument(doc, (id) => data.get(id));
    expect(mediaPaths(doc)).toEqual([`assets/media/${film.id}.mp4`, `assets/media/${sound.id}.mp3`]);
    expect([...files.keys()].filter((f) => f.startsWith("assets/"))).toEqual([assetPath(poster)]);
    const read = deserializeDocument(files, new Set(mediaPaths(doc)));
    expect(read.doc).toEqual(doc);
    expect([...read.assets.keys()]).toEqual([poster.id]);
    expect(() => deserializeDocument(files)).toThrow(DocumentFormatError);
  });
  it("refuses objects with a file of another kind", () => {
    for (const node of [createAudio(film, rect), createVideo(sound, null, rect), createImage(film as unknown as ImageAsset, rect)]) {
      const start = project();
      const doc = cmd.addNodes(start, start.slideOrder[0] as string, [node]);
      const files = serializeDocument(doc, (id) => data.get(id));
      expect(() => deserializeDocument(files, new Set(mediaPaths(doc)))).toThrow("Wrong kind of asset");
    }
  });
});
