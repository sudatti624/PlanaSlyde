import { expect, it } from "vitest";
import { decodeFrame, encodeFrame } from "./frame";

it("round-trips binary frames", () => {
  const files = new Map([["document.json", new TextEncoder().encode("日本")], ["empty", new Uint8Array()], ["b", new Uint8Array([0, 255])]]);
  const frame = encodeFrame({ files, media: new Set(["assets/media/a.mp4"]) }, "C:\\資料.plana");
  expect(decodeFrame(frame.buffer as ArrayBuffer)).toEqual({ files, media: new Set(["assets/media/a.mp4"]) });
});
