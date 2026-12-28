import { describe, expect, it } from "vitest";
import { solid } from "./factory";
import { inkOn, layoutNodes, SLIDE_LAYOUTS } from "./layouts";

const TEXTS = { title: "Title", subtitle: "Subtitle", body: "Body" };
const SIZES = [{ width: 1920, height: 1080 }, { width: 1440, height: 1080 }, { width: 1080, height: 1080 }, { width: 1080, height: 1920 }, { width: 3840, height: 2160 }];

describe("layoutNodes", () => {
  for (const layout of SLIDE_LAYOUTS)
    it(`leaves room for a title of two lines: ${layout}`, () => {
      for (const size of SIZES) {
        const nodes = layoutNodes(layout, size, solid("#FFFFFF"), TEXTS).map((n, i) => ({ ...n, height: n.style.fontSize * n.style.lineHeight * (i === 0 ? 2 : 1) }));
        for (const n of nodes) {
          expect(n.x).toBeGreaterThan(0);
          expect(n.y).toBeGreaterThan(0);
          expect(n.x + n.width).toBeLessThan(size.width);
          expect(n.y + n.height).toBeLessThan(size.height);
        }
        nodes.forEach((a, i) => {
          for (const b of nodes.slice(i + 1)) expect(a.x + a.width <= b.x || a.y + a.height <= b.y).toBe(true);
        });
      }
    });

  it("starts with the title and keeps blank slides empty", () => {
    expect(layoutNodes("blank", { width: 1920, height: 1080 }, solid("#FFFFFF"), TEXTS)).toEqual([]);
    for (const layout of SLIDE_LAYOUTS.slice(1)) expect(layoutNodes(layout, { width: 1920, height: 1080 }, solid("#FFFFFF"), TEXTS)[0]?.text).toBe("Title");
  });
});

it("writes in a color that can be read", () => {
  expect(inkOn(solid("#FFFFFF"))).toBe("#202020");
  expect(inkOn(solid("#202020"))).toBe("#FFFFFF");
  expect(inkOn({ type: "linear", angle: 0, opacity: 1, stops: [{ offset: 0, color: "#DDD2FA" }, { offset: 1, color: "#BCEBFA" }] })).toBe("#202020");
});
