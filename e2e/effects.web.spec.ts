import { expect, test, type Page } from "@playwright/test";
import { on } from "./canvas";
import { addPicture } from "./pictures";

/** Edges may be smoothed differently. A shift of about one pixel is more than this. */
const SAME = 0.001;

/** Share of the pixels that differ clearly. */
const difference = (page: Page, a: Buffer, b: Buffer, level = 60) =>
  page.evaluate(async ({ images, level }) => {
    const [x, y] = await Promise.all(images.map(async (data) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
      const g = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d");
      if (!g) throw new Error("no context");
      g.drawImage(bitmap, 0, 0);
      return g.getImageData(0, 0, bitmap.width, bitmap.height).data;
    }));
    if (!x || !y) throw new Error("no image");
    let changed = 0;
    for (let i = 0; i < x.length; i += 4) if (Math.abs((x[i] ?? 0) - (y[i] ?? 0)) > level) changed++;
    return changed / (x.length / 4);
  }, { images: [a.toString("base64"), b.toString("base64")], level });

async function start(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "白紙" }).click();
  await page.getByRole("button", { name: /\(1\/1\)$/ }).locator("canvas").waitFor();
}

async function addText(page: Page, x: number, y: number, text: string) {
  await page.mouse.dblclick(...(await on(page, x, y)));
  await page.getByRole("textbox", { name: "テキスト" }).fill(text);
  await page.keyboard.press("Escape");
}

test("puts a color behind text and gives objects a shadow", async ({ page }) => {
  await start(page);
  await addPicture(page);
  const tools = page.getByRole("group", { name: "選択したものの操作" });
  await tools.getByRole("button", { name: "影", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "浮かせる" }).click();
  await page.keyboard.press("Escape");

  await addText(page, 200, 150, "背景のある文字\n二行目は短い");
  await tools.getByRole("button", { name: "文字の背景" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "#FFDE45" }).click();
  await page.getByRole("button", { name: "書式", exact: true }).click();
  const panel = page.getByRole("complementary", { name: "書式" });
  await expect(panel.getByRole("button", { name: "文字に沿う" })).toHaveAttribute("aria-pressed", "true");

  await addText(page, 200, 850, "影と縁取り");
  await tools.getByRole("textbox", { name: "文字サイズ" }).fill("120");
  await page.keyboard.press("Enter");
  await panel.getByRole("group", { name: "影" }).getByRole("button", { name: "光らせる" }).click();
  await expect(panel.getByRole("group", { name: "影" }).getByRole("button", { name: "光らせる" })).toHaveAttribute("aria-pressed", "true");
  const outline = panel.getByRole("region", { name: "文字の縁取り" });
  await outline.getByRole("textbox", { name: "太さ" }).fill("6");
  await page.keyboard.press("Enter");
  await expect(outline.locator("input[maxlength]")).toHaveValue("#FFFFFF");
  await page.waitForTimeout(300);
  await page.screenshot({ path: "test-results/effects.png" });

  // The field for typing looks like the finished text.
  await page.mouse.dblclick(...(await on(page, 260, 150)));
  await page.waitForTimeout(300);
  await page.screenshot({ path: "test-results/effects-typing.png" });
});

test("keeps the letters in place when they get an outline or a shadow", async ({ page }) => {
  await start(page);
  await addText(page, 500, 500, "位置 Position\n短い");
  await page.getByRole("button", { name: "書式", exact: true }).click();
  const panel = page.getByRole("complementary", { name: "書式" });
  const shadow = panel.getByRole("group", { name: "影" });
  await panel.getByRole("button", { name: "詳細設定" }).first().click();
  const picture = async () => {
    await page.waitForTimeout(250);
    return page.getByTestId("canvas").screenshot();
  };
  const before = await picture();
  await page.getByTestId("canvas").focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowRight");
  expect(await difference(page, before, await picture()), "a small shift").toBeGreaterThan(SAME);
  for (const align of ["左揃え", "中央揃え", "右揃え"]) {
    await page.getByRole("button", { name: "文字揃え" }).click();
    await page.getByRole("menuitemradio", { name: align }).click();
    const plain = await picture();
    // White on a white slide: only a shift of the letters could be seen.
    await panel.getByRole("region", { name: "文字の縁取り" }).getByRole("textbox", { name: "太さ" }).fill("8");
    await page.keyboard.press("Enter");
    expect(await difference(page, plain, await picture()), `outline, ${align}`).toBeLessThan(SAME);
    await shadow.getByRole("button", { name: "浮かせる" }).click();
    const visible = await picture();
    expect(await difference(page, plain, visible, 20), `visible shadow, ${align}`).toBeGreaterThan(SAME);
    await panel.getByRole("region", { name: "影" }).locator("input[maxlength]").fill("#FFFFFF");
    await page.keyboard.press("Enter");
    expect(await difference(page, plain, await picture()), `shadow, ${align}`).toBeLessThan(SAME);
    // Without blur and offset, a shadow hides behind the letters that cast it.
    const exact = async (name: string, value: string) => {
      await panel.getByRole("region", { name: "影" }).getByRole("textbox", { name }).fill(value);
      await page.keyboard.press("Enter");
    };
    await exact("ぼかし", "0");
    await exact("横のずれ", "0");
    await exact("縦のずれ", "0");
    await panel.getByRole("region", { name: "影" }).locator("input[maxlength]").fill("#202020");
    await panel.getByRole("region", { name: "文字の縁取り" }).getByRole("textbox", { name: "太さ" }).fill("0");
    await page.keyboard.press("Enter");
    expect(await difference(page, plain, await picture()), `shadow behind the letters, ${align}`).toBeLessThan(SAME * 1.5);
    await shadow.getByRole("button", { name: "なし" }).click();
    await panel.getByRole("region", { name: "文字の縁取り" }).getByRole("textbox", { name: "太さ" }).fill("0");
    await page.keyboard.press("Enter");
  }
});
