import { describe, expect, it } from "vitest";
import { SHADOW_PRESETS, presetShadow, shadowPresetOf } from "./effects";
import { createShape, createText } from "./factory";
import { shadowSchema } from "./model";

const rect = { x: 0, y: 0, width: 200, height: 100 };

describe("shadow presets", () => {
  it("recognizes each preset on every kind of object, in any color", () => {
    for (const node of [createShape("s", "rectangle", rect), createText("t", "a", rect), createText("t", "a", rect, { fontSize: 200 })])
      for (const preset of SHADOW_PRESETS)
        expect(shadowPresetOf({ ...node, shadow: { ...presetShadow(node, preset), color: "#FF0000" } })).toBe(preset);
    expect(shadowPresetOf(createShape("s", "rectangle", rect))).toBeNull();
  });
  it("grows with the letters, but not with the box behind them", () => {
    const text = (fontSize: number) => createText("t", "a", rect, { fontSize });
    expect(presetShadow(text(200), "soft").blur).toBeGreaterThan(presetShadow(text(40), "soft").blur);
    const boxed = createText("t", "a", rect, { background: { color: "#FFDE45", opacity: 1, padding: 10, radius: 0, fit: "box" } });
    expect(presetShadow(boxed, "soft")).toEqual(presetShadow(createShape("s", "rectangle", rect), "soft"));
  });
  it("stays within the limits of the file format", () => {
    for (const p of SHADOW_PRESETS) expect(shadowSchema.safeParse(presetShadow(createText("t", "a", rect, { fontSize: 2000 }), p)).success).toBe(true);
  });
});
