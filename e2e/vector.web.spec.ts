import { expect, test, type Page } from "@playwright/test";
import { on } from "./canvas";

let errors: string[];
test.beforeEach(async ({ page }) => {
  errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => (m.type() === "error" || m.type() === "warning") && errors.push(m.text()));
  await page.goto("/");
  await page.getByRole("button", { name: "白紙" }).click();
  await page.getByRole("button", { name: /\(1\/1\)$/ }).locator("canvas").waitFor();
  await page.getByRole("tab", { name: "レイヤー" }).click();
});
test.afterEach(() => expect(errors).toEqual([]));

const tools = (page: Page) => page.getByRole("group", { name: "選択したものの操作" });
const layers = (page: Page) => page.getByRole("tabpanel", { name: "レイヤー" }).getByRole("listitem");
const menu = async (page: Page, name: string) => {
  await page.getByRole("button", { name: "図形", exact: true }).click();
  await page.getByRole("menuitem", { name }).click();
};
const click = async (page: Page, x: number, y: number) => page.mouse.click(...(await on(page, x, y)));
const drag = async (page: Page, from: [number, number], ...to: [number, number][]) => {
  await page.mouse.move(...(await on(page, ...from)));
  await page.mouse.down();
  for (const p of to) await page.mouse.move(...(await on(page, ...p)), { steps: 3 });
  await page.mouse.up();
};
async function size(page: Page): Promise<number[]> {
  const place = page.getByRole("complementary", { name: "書式" }).getByRole("region", { name: "位置とサイズ" });
  return Promise.all(["X", "Y", "幅", "高さ"].map(async (name) => Math.round(Number(await place.getByRole("textbox", { name, exact: true }).inputValue()))));
}

test("draws with the pen and moves its points", async ({ page }) => {
  await page.keyboard.press("p");
  await click(page, 600, 700);
  await click(page, 960, 300);
  await click(page, 1200, 500);
  // The last point can be taken back while drawing.
  await page.keyboard.press("Control+z");
  await drag(page, [1320, 700], [1320, 800]);
  await page.mouse.move(...(await on(page, 1000, 850)));
  await page.screenshot({ path: "test-results/vector-pen.png" });
  await click(page, 600, 700);
  await expect(layers(page)).toHaveText(["パス"]);
  await page.getByRole("button", { name: "書式", exact: true }).click();
  const [x, y, w] = await size(page);
  expect(Math.abs((x ?? 0) - 600) + Math.abs((y ?? 0) - 300)).toBeLessThan(6);

  await tools(page).getByRole("button", { name: "点を編集" }).click();
  await drag(page, [960, 300], [960, 200]);
  expect(Math.abs(((await size(page))[1] ?? 0) - 200)).toBeLessThan(6);
  // A new point in the middle of a line, then a curve.
  await drag(page, [780, 450], [500, 400]);
  const [left] = await size(page);
  expect(Math.abs((left ?? 0) - 500)).toBeLessThan(8);
  await page.mouse.dblclick(...(await on(page, 500, 400)));
  await page.waitForTimeout(200);
  await page.screenshot({ path: "test-results/vector-points.png" });
  expect((await size(page))[0]).toBeLessThan(500);
  await page.keyboard.press("Delete");
  expect(Math.abs(((await size(page))[0] ?? 0) - 600)).toBeLessThan(6);
  expect(Math.abs(((await size(page))[2] ?? 0) - (w ?? 0))).toBeLessThan(6);
  await expect(layers(page)).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(tools(page).getByRole("button", { name: "点を編集" })).toHaveAttribute("aria-pressed", "false");
});

test("draws freehand and turns shapes into paths", async ({ page }) => {
  await page.keyboard.press("b");
  await drag(page, [300, 300], [500, 200], [700, 400], [900, 250]);
  await drag(page, [300, 600], [500, 500], [700, 700]);
  await expect(layers(page)).toHaveText(["パス", "パス"]);
  await page.keyboard.press("Escape");
  await menu(page, "楕円");
  await drag(page, [1000, 300], [1400, 700]);
  await page.getByRole("button", { name: "書式", exact: true }).click();
  const before = await size(page);
  await page.getByRole("complementary", { name: "書式" }).getByRole("button", { name: "点を編集" }).click();
  expect(await size(page)).toEqual(before);
  await drag(page, [1200, 300], [1200, 200]);
  await page.screenshot({ path: "test-results/vector-shape.png" });
  expect((await size(page))[3]).toBeGreaterThan((before[3] ?? 0) + 80);
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await expect(layers(page).first()).toHaveText("楕円");
});

test("finds an icon and shows it in every color and size", async ({ page }) => {
  await menu(page, "アイコン");
  const dialog = page.getByRole("dialog", { name: "アイコン" });
  await dialog.getByRole("button", { name: "rocket" }).waitFor();
  await page.waitForTimeout(200);
  await page.screenshot({ path: "test-results/vector-icons.png" });
  await dialog.getByRole("searchbox").fill("電話");
  await expect(dialog.getByRole("button", { name: "phone", exact: true })).toBeVisible();
  await dialog.getByRole("searchbox").fill("rocket");
  await expect(dialog.getByRole("button", { name: "phone", exact: true })).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(layers(page)).toHaveText(["rocket"]);
  await page.getByRole("button", { name: "書式", exact: true }).click();
  const place = page.getByRole("complementary", { name: "書式" }).getByRole("region", { name: "位置とサイズ" });
  await place.getByRole("textbox", { name: "幅" }).fill("600");
  await place.getByRole("textbox", { name: "高さ" }).fill("600");
  await page.keyboard.press("Tab");
  await page.waitForTimeout(300);
  await page.screenshot({ path: "test-results/vector-icon.png" });
});

test("breaks an SVG into shapes", async ({ page }) => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20"><rect width="20" height="20" fill="tomato"/><circle cx="30" cy="10" r="8" fill="none" stroke="rgb(0 0 255 / 50%)" stroke-width="2"/><text x="1" y="9">a</text></svg>';
  await page.locator('input[type="file"]').setInputFiles({ name: "図.svg", mimeType: "image/svg+xml", buffer: Buffer.from(svg) });
  await expect(tools(page)).toBeVisible();
  await page.getByRole("button", { name: "書式", exact: true }).click();
  await page.getByRole("button", { name: "図形に分解" }).click();
  await expect(page.getByText("図形にできない部分が 1 個")).toBeVisible();
  await expect(layers(page)).toHaveCount(3);
  await page.waitForTimeout(300);
  await page.screenshot({ path: "test-results/vector-svg.png" });
  await page.keyboard.press("Control+z");
  await expect(layers(page)).toHaveText(["図.svg"]);
});
