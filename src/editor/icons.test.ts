import { expect, it } from "vitest";
import { COMMON_ICONS, ICON_WORDS } from "./iconWords";
import { createIcon, findIcons, loadIcons } from "./icons";
import { strokeWidthOf } from "@/engine/path";

it("finds icons in both languages and draws every one", async () => {
  const icons = await loadIcons();
  const names = (q: string) => findIcons(icons, q).slice(0, 12).map((i) => i.name);
  expect(names("rocket")[0]).toBe("rocket");
  expect(names("電話")).toContain("phone");
  expect(names("グラフ").join()).toContain("chart");
  expect(names("arrow up")[0]).toBe("arrow-up");
  expect(names("zzzz")).toEqual([]);
  expect(COMMON_ICONS.filter((n) => !icons.has(n))).toEqual([]);
  expect(Object.keys(ICON_WORDS).filter((w) => names(w).length === 0)).toEqual([]);
  for (const icon of icons.values()) {
    const node = createIcon(icon, { x: 100, y: 100 }, 48, "#000000");
    expect(node.paths.length, icon.name).toBeGreaterThan(0);
    expect(strokeWidthOf(node)).toBeCloseTo(4);
  }
});
