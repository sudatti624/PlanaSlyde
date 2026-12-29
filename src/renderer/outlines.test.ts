import { expect, it, vi } from "vitest";

// Only the browser has fonts to measure.
vi.mock("./text", () => ({}));
const { mayOutline, toPdf } = await import("./outlines");

/** A font file with nothing but the start of its tables. */
function font(tables: Record<string, number>, collection = false): Uint8Array {
  const names = Object.keys(tables);
  const start = collection ? 20 : 0;
  const view = new DataView(new ArrayBuffer(start + 12 + names.length * 16 + names.length * 12));
  const write = (at: number, text: string) => [...text].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  if (collection) {
    write(0, "ttcf");
    view.setUint32(16, start);
  }
  view.setUint16(start + 4, names.length);
  names.forEach((name, i) => {
    const at = start + 12 + names.length * 16 + i * 12;
    write(start + 12 + i * 16, name);
    view.setUint32(start + 12 + i * 16 + 8, at);
    view.setUint16(at + 8, tables[name] ?? 0);
  });
  return new Uint8Array(view.buffer);
}

it("respects what a font allows", () => {
  expect(mayOutline(font({ glyf: 0, "OS/2": 0 }), 0)).toBe(true);
  expect(mayOutline(font({ "OS/2": 8 }), 0)).toBe(true);
  expect(mayOutline(font({ "OS/2": 2 }), 0)).toBe(false);
  expect(mayOutline(font({ glyf: 0, "OS/2": 0x200 }), 0)).toBe(false);
  expect(mayOutline(font({ glyf: 0, "OS/2": 2 }, true), 1)).toBe(false);
  expect(mayOutline(font({ glyf: 0, COLR: 0 }), 0)).toBe(false);
});

it("turns quadratic curves into cubic ones", () => {
  expect(toPdf("M0,0L30,0Q60,30 90,0C1,2 3,4 5.25,6Z")).toBe("0 0 m\n30 0 l\n50 20 70 20 90 0 c\n1 2 3 4 5.3 6 c\nh");
});
