import { expect, test, type Page } from "@playwright/test";
import { on } from "./canvas";
import { addPicture } from "./pictures";

let errors: string[];
test.beforeEach(async ({ page }) => {
  errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => (m.type() === "error" || m.type() === "warning") && errors.push(m.text()));
  await page.goto("/");
  await page.getByRole("button", { name: "白紙" }).click();
  await page.getByRole("button", { name: /\(1\/1\)$/ }).locator("canvas").waitFor();
});
test.afterEach(() => expect(errors).toEqual([]));

const tools = (page: Page) => page.getByRole("group", { name: "選択したものの操作" });
const panel = (page: Page) => page.getByRole("complementary", { name: "書式" });
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20"><script>window.hacked = 1</script><rect width="20" height="20" fill="#ff0000"/><rect x="20" width="20" height="20" fill="#0000ff"/><image href="http://127.0.0.1:9/x.png" width="1" height="1"/></svg>`;

/** The mean colour of a small area of the slide. */
async function pixel(page: Page, x: number, y: number): Promise<[number, number, number]> {
  const [px, py] = await on(page, x, y);
  const shot = await page.screenshot({ clip: { x: Math.round(px) - 1, y: Math.round(py) - 1, width: 3, height: 3 } });
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const g = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d");
    if (!g) throw new Error("no context");
    g.drawImage(image, 0, 0, 1, 1);
    const [r = 0, gr = 0, b = 0] = g.getImageData(0, 0, 1, 1).data;
    return [r, gr, b] as [number, number, number];
  }, shot.toString("base64"));
}
const near = (a: number[], b: number[], by = 12) => a.every((v, i) => Math.abs(v - (b[i] ?? 0)) <= by);

const addSvg = async (page: Page, text = SVG) => {
  await page.locator('input[type="file"]').setInputFiles({ name: "図.svg", mimeType: "image/svg+xml", buffer: Buffer.from(text) });
  await expect(tools(page)).toBeVisible();
};

test("crops a picture and brings it back", async ({ page }) => {
  await addPicture(page);
  await tools(page).getByRole("button", { name: "切り抜き" }).click();
  const dialog = page.getByRole("dialog", { name: "切り抜き" });
  const area = dialog.getByRole("application", { name: "残す部分" });
  await expect(area).toHaveAttribute("data-crop", "0.000,0.000,1.000,1.000");
  await dialog.getByRole("button", { name: "1:1" }).click();
  await expect(area).toHaveAttribute("data-crop", "0.167,0.000,0.667,1.000");
  await dialog.getByRole("button", { name: "自由" }).click();
  const box = await dialog.locator('[data-handle="1,1"]').boundingBox();
  if (!box) throw new Error("no handle");
  await page.mouse.move(box.x + 12, box.y + 12);
  await page.mouse.down();
  await page.mouse.move(box.x - 150, box.y - 100, { steps: 4 });
  await page.mouse.up();
  await page.screenshot({ path: "test-results/design-crop.png" });
  await area.focus();
  await page.keyboard.press("ArrowLeft");
  const chosen = await area.getAttribute("data-crop");
  await dialog.getByRole("button", { name: "切り抜く" }).click();
  await expect(dialog).toHaveCount(0);
  await page.waitForTimeout(200);
  await page.screenshot({ path: "test-results/design-cropped.png" });
  await tools(page).getByRole("button", { name: "切り抜き" }).click();
  await expect(area).toHaveAttribute("data-crop", chosen ?? "");
  await dialog.getByRole("button", { name: "全体に戻す" }).click();
  await dialog.getByRole("button", { name: "切り抜く" }).click();
  await tools(page).getByRole("button", { name: "切り抜き" }).click();
  await expect(area).toHaveAttribute("data-crop", "0.000,0.000,1.000,1.000");
});

test("adds SVG files from a file and from the clipboard, without running them", async ({ page }) => {
  await addSvg(page);
  await page.getByRole("tab", { name: "レイヤー" }).click();
  await expect.poll(async () => near(await pixel(page, 955, 540), [255, 0, 0])).toBe(true);
  expect(near(await pixel(page, 965, 540), [0, 0, 255])).toBe(true);
  await page.evaluate((text) => {
    const data = new DataTransfer();
    data.setData("text/plain", text);
    document.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, SVG.replace("#ff0000", "#00ff00"));
  await expect(page.getByRole("tabpanel", { name: "レイヤー" }).getByRole("listitem")).toHaveCount(2);
  expect(await page.evaluate(() => "hacked" in window)).toBe(false);
});

test("blurs an object, looks through glass and mixes colours", async ({ page }) => {
  await addSvg(page);
  // Covers the middle, where red and blue meet.
  await page.getByRole("button", { name: "図形", exact: true }).click();
  await page.getByRole("menuitem", { name: "四角形" }).click();
  const [x0, y0] = await on(page, 760, 440);
  const [x1, y1] = await on(page, 1160, 640);
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  await page.mouse.move(x1, y1, { steps: 4 });
  await page.mouse.up();
  await page.getByRole("button", { name: "書式", exact: true }).click();
  const blur = panel(page).getByRole("region", { name: "ぼかし" });
  await blur.getByRole("button", { name: "すりガラス" }).click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: "test-results/design-glass.png" });
  // The edge between the colours is gone, while it is still sharp outside of the glass.
  const [left, right] = [await pixel(page, 952, 500), await pixel(page, 968, 500)];
  expect(near(left, right, 100)).toBe(true);
  expect(near(await pixel(page, 952, 700), [255, 0, 0])).toBe(true);

  await blur.getByRole("button", { name: "なし" }).click();
  await panel(page).getByRole("button", { name: "描画モード" }).click();
  await page.getByRole("menuitemradio", { name: "乗算" }).click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: "test-results/design-multiply.png" });
  // #DDD2FA multiplied with red.
  expect(near(await pixel(page, 850, 500), [0xdd, 0, 0])).toBe(true);
  await panel(page).getByRole("button", { name: "描画モード" }).click();
  await page.getByRole("menuitemradio", { name: "差の絶対値" }).click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: "test-results/design-difference.png" });
  expect(near(await pixel(page, 850, 500), [255 - 0xdd, 0xd2, 0xfa])).toBe(true);

  await panel(page).getByRole("button", { name: "描画モード" }).click();
  await page.getByRole("menuitemradio", { name: "通常" }).click();
  await blur.getByRole("button", { name: "全体" }).click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: "test-results/design-blur.png" });
  await page.keyboard.press("F5");
  await expect(page.getByRole("dialog", { name: "発表" })).toBeVisible();
  await page.waitForTimeout(500);
  await page.screenshot({ path: "test-results/design-present.png" });
});
