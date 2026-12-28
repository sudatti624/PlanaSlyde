import { expect, it } from "vitest";
import { fitTextBox } from "./factory";

it("keeps new text on the slide", () => {
  expect(fitTextBox(200, 640, 1920)).toEqual({ x: 200, width: 640 });
  for (const x of [1300, 1600, 1800, 1919]) {
    const box = fitTextBox(x, 640, 1920);
    expect(box.x + box.width).toBeLessThan(1920);
    expect(box.width).toBeGreaterThanOrEqual(288);
  }
  expect(fitTextBox(2000, 640, 1920)).toEqual({ x: 2000, width: 640 });
  expect(fitTextBox(10, 640, 400).width).toBeLessThan(390);
});
