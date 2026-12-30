import { describe, expect, it } from "vitest";
import { createImage } from "./factory";
import { sniffImageType } from "./imageType";
import type { ImageAsset } from "./model";
import { cropNode, dragCrop, FULL_CROP, placePicture, shapeCrop, visibleCrop } from "./picture";
import { svgSize } from "./svg";

const asset: ImageAsset = { id: "a".repeat(64), name: "p", mime: "image/png", byteLength: 1, width: 400, height: 200 };
const node = (width: number, height: number) => createImage(asset, { x: 100, y: 100, width, height });

describe("crops", () => {
  it("places the picture as before when nothing is cropped", () => {
    expect(placePicture(asset, node(200, 200))).toEqual({ source: { x: 100, y: 0, width: 200, height: 200 }, target: { x: 0, y: 0, width: 200, height: 200 } });
    expect(placePicture(asset, { ...node(200, 200), fit: "contain" }).target).toEqual({ x: 0, y: 50, width: 200, height: 100 });
    expect(placePicture(asset, { ...node(200, 200), fit: "fill" }).source).toEqual({ x: 0, y: 0, width: 400, height: 200 });
  });

  it("fits only the cropped part", () => {
    const crop = { x: 0.5, y: 0, width: 0.5, height: 1 };
    expect(placePicture(asset, { ...node(200, 200), crop })).toEqual({ source: { x: 200, y: 0, width: 200, height: 200 }, target: { x: 0, y: 0, width: 200, height: 200 } });
  });

  it("keeps what stays visible in its place, also when turned", () => {
    const n = node(400, 200);
    expect(visibleCrop(asset, n)).toEqual(FULL_CROP);
    expect(cropNode(n, asset, { x: 0.25, y: 0, width: 0.5, height: 1 })).toMatchObject({ x: 200, y: 100, width: 200, height: 200 });
    const turned = cropNode({ ...n, rotation: 90 }, asset, { x: 0, y: 0, width: 0.5, height: 1 });
    // The left half of a picture that is turned clockwise is at the top.
    expect(turned.x + turned.width / 2).toBeCloseTo(300);
    expect(turned.y + turned.height / 2).toBeCloseTo(100);
  });

  it("brings back everything", () => {
    const n = node(400, 200);
    const cropped = cropNode(n, asset, { x: 0.1, y: 0.2, width: 0.3, height: 0.4 });
    const back = cropNode(cropped, asset, FULL_CROP);
    expect(back.crop).toBeNull();
    for (const key of ["x", "y", "width", "height"] as const) expect(back[key]).toBeCloseTo(n[key]);
  });

  it("keeps crops inside of the picture and in their shape", () => {
    expect(dragCrop({ x: 0.5, y: 0.5, width: 0.5, height: 0.5 }, { x: 0, y: 0 }, 1, -1, null)).toEqual({ x: 0.5, y: 0, width: 0.5, height: 0.5 });
    expect(dragCrop(FULL_CROP, { x: -1, y: 0 }, 0.25, 0, null)).toEqual({ x: 0.25, y: 0, width: 0.75, height: 1 });
    const c = dragCrop({ x: 0.2, y: 0.2, width: 0.2, height: 0.2 }, { x: 1, y: 1 }, 5, 0, 2);
    expect(c.width / c.height).toBeCloseTo(2);
    expect(c.x + c.width).toBeLessThanOrEqual(1.000001);
    expect(shapeCrop(FULL_CROP, 0.5)).toEqual({ x: 0.25, y: 0, width: 0.5, height: 1 });
  });
});

describe("SVG", () => {
  const bytes = (s: string) => new TextEncoder().encode(s);
  it("is recognized by its first element", () => {
    expect(sniffImageType(bytes('<?xml version="1.0"?>\n<!-- a > b -->\n<!DOCTYPE svg PUBLIC "x" "y">\n<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBe("image/svg+xml");
    expect(sniffImageType(bytes("\uFEFF<svg></svg>"))).toBe("image/svg+xml");
    expect(sniffImageType(bytes("<html><svg></svg></html>"))).toBeNull();
    expect(sniffImageType(bytes("svg"))).toBeNull();
  });
  it("knows its size", () => {
    expect(svgSize("2in", "48pt", null)).toEqual({ width: 192, height: 64 });
    expect(svgSize("100%", "100%", "0 0 24 12")).toEqual({ width: 24, height: 12 });
    expect(svgSize("48", null, "0,0,24,12")).toEqual({ width: 48, height: 24 });
    expect(svgSize(null, null, null)).toEqual({ width: 300, height: 150 });
    expect(svgSize(" 2 in ", "48", null)).toEqual({ width: 192, height: 48 });
    // Would take minutes if every space were tried again.
    expect(svgSize(`1${" ".repeat(1_000_000)}!`, "48", null)).toEqual({ width: 300, height: 48 });
  });
});
