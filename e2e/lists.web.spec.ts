import { expect, test, type Page } from "@playwright/test";
import { on } from "./canvas";

/** Edges of the dark letters on the canvas, as [left, top, right, bottom] in pixels of the window. */
async function ink(page: Page): Promise<number[]> {
  const canvas = await page.getByTestId("canvas").boundingBox();
  const [x, y] = await on(page, 100, 100);
  const [right, bottom] = await on(page, 1800, 1000);
  if (!canvas) throw new Error("no canvas");
  const shot = await page.screenshot({ clip: { x, y, width: right - x, height: bottom - y } });
  return page.evaluate(async (data) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
    const g = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d");
    if (!g) throw new Error("no context");
    g.drawImage(bitmap, 0, 0);
    const { data: pixels, width, height } = g.getImageData(0, 0, bitmap.width, bitmap.height);
    const box = [width, height, 0, 0];
    for (let i = 0; i < width * height; i++) {
      // The selection and the caret are violet, the letters nearly black.
      if ((pixels[i * 4 + 2] ?? 255) > 110) continue;
      const [px, py] = [i % width, Math.floor(i / width)];
      box[0] = Math.min(box[0] ?? 0, px);
      box[1] = Math.min(box[1] ?? 0, py);
      box[2] = Math.max(box[2] ?? 0, px);
      box[3] = Math.max(box[3] ?? 0, py);
    }
    return box;
  }, shot.toString("base64"));
}

async function start(page: Page, text: string) {
  await page.goto("/");
  await page.getByRole("button", { name: "白紙" }).click();
  await page.getByRole("button", { name: /\(1\/1\)$/ }).locator("canvas").waitFor();
  await page.mouse.dblclick(...(await on(page, 500, 300)));
  await page.getByRole("textbox", { name: "テキスト" }).fill(text);
  await page.keyboard.press("Escape");
}

const pressed = (page: Page, name: string) => expect(page.getByRole("group", { name: "選択したものの操作" }).getByRole("button", { name, exact: true }));

test("draws lists, italics and underlines where they were typed", async ({ page }) => {
  test.slow();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await start(page, "最初の項目 First\n\n長い項目は次の行に続き、二行目も文字の先頭にそろえて表示する。Long items wrap\nlast one");
  const tools = page.getByRole("group", { name: "選択したものの操作" });
  await page.keyboard.press("Control+i");
  await page.keyboard.press("Control+u");
  await pressed(page, "斜体").toHaveAttribute("aria-pressed", "true");
  await pressed(page, "下線").toHaveAttribute("aria-pressed", "true");
  for (const list of ["点", "番号"]) {
    await tools.getByRole("button", { name: "箇条書き" }).click();
    await page.getByRole("menuitemradio", { name: list }).click();
    for (const align of ["左揃え", "中央揃え", "右揃え"]) {
      await tools.getByRole("button", { name: "文字揃え" }).click();
      await page.getByRole("menuitemradio", { name: align }).click();
      await page.waitForTimeout(250);
      const drawn = await ink(page);
      await page.screenshot({ path: `test-results/lists/${list}-${align}.png` });
      await page.keyboard.press("Enter");
      await expect(page.getByRole("textbox", { name: "テキスト", exact: true })).toBeFocused();
      await page.keyboard.press("Control+End");
      await page.waitForTimeout(250);
      const typed = await ink(page);
      await page.screenshot({ path: `test-results/lists/${list}-${align}-typing.png` });
      await page.keyboard.press("Escape");
      drawn.forEach((edge, i) => expect(Math.abs(edge - (typed[i] ?? 0)), `${list}, ${align}: ${drawn.join()} and ${typed.join()}`).toBeLessThanOrEqual(2));
    }
  }
  expect(errors).toEqual([]);
});

test("changes the letters while typing, as one step with the text", async ({ page }) => {
  await start(page, "本文");
  await page.keyboard.press("Enter");
  const field = page.getByRole("textbox", { name: "テキスト", exact: true });
  await expect(field).toBeFocused();
  await page.keyboard.press("Control+b");
  await page.keyboard.press("Control+u");
  await expect(field).toHaveCSS("font-weight", "700");
  await expect(page.locator("[data-underline]")).toHaveCount(1);
  await field.pressSequentially("太い下線");
  await page.keyboard.press("Escape");
  await pressed(page, "太字").toHaveAttribute("aria-pressed", "true");
  await pressed(page, "下線").toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Control+z");
  await pressed(page, "太字").toHaveAttribute("aria-pressed", "false");
  await pressed(page, "下線").toHaveAttribute("aria-pressed", "false");
});
