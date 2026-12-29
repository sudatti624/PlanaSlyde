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
  await page.getByRole("button", { name: "書式", exact: true }).click();
});
test.afterEach(() => expect(errors).toEqual([]));

const format = (page: Page) => page.getByRole("complementary", { name: "書式" });
async function rectangle(page: Page, x: number, y: number, width: number, height: number) {
  await page.keyboard.press("Escape");
  await page.keyboard.press("r");
  await page.mouse.move(...(await on(page, x, y)));
  await page.mouse.down();
  await page.mouse.move(...(await on(page, x + width, y + height)), { steps: 3 });
  await page.mouse.up();
}
const field = (page: Page, name: string) => format(page).getByRole("region", { name: "位置とサイズ" }).getByRole("textbox", { name, exact: true });
/** Position of a layer, with the list of layers open. */
async function place(page: Page, layer: number): Promise<number[]> {
  await page.getByRole("tabpanel", { name: "レイヤー" }).getByRole("button", { name: /^(四角形|Text)/ }).nth(layer).click();
  return Promise.all(["X", "Y", "幅", "高さ"].map(async (n) => Math.round(Number(await field(page, n).inputValue()))));
}

test("lines objects up and keeps them so", async ({ page }) => {
  await rectangle(page, 200, 300, 200, 200);
  await rectangle(page, 460, 340, 200, 100);
  await rectangle(page, 760, 320, 100, 200);
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Shift+a");
  const stack = format(page).getByRole("region", { name: "自動レイアウト" });
  await expect(stack.getByRole("button", { name: "横" })).toHaveAttribute("aria-pressed", "true");
  await stack.getByRole("textbox", { name: "間隔" }).fill("40");
  await page.waitForTimeout(200);
  await page.screenshot({ path: "test-results/reuse-stack.png" });
  await page.getByRole("tab", { name: "レイヤー" }).click();
  const [, , last] = [await place(page, 2), await place(page, 1), await place(page, 0)];
  expect(Math.abs((last[0] ?? 0) - 680)).toBeLessThan(8);
  // Growing the first one moves the others.
  await place(page, 2);
  await field(page, "幅").fill("500");
  await page.keyboard.press("Tab");
  expect(Math.abs(((await place(page, 0))[0] ?? 0) - 980)).toBeLessThan(8);
  // Dragged past the second one, it changes places with it.
  await place(page, 0);
  const [x, y] = [(await place(page, 0))[0] ?? 0, (await place(page, 0))[1] ?? 0];
  await page.mouse.move(...(await on(page, x + 50, y + 100)));
  await page.mouse.down();
  await page.mouse.move(...(await on(page, 760, y + 100)), { steps: 6 });
  await page.mouse.up();
  expect((await place(page, 0))[0]).toBeLessThan((await place(page, 1))[0] ?? 0);
});

test("changes all uses of a component at once", async ({ page }) => {
  await rectangle(page, 200, 200, 400, 200);
  await page.keyboard.press("Escape");
  await page.keyboard.press("t");
  await page.mouse.click(...(await on(page, 260, 260)));
  await page.keyboard.type("Text");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Control+Shift+K");
  await expect(format(page).getByRole("region", { name: "部品" })).toContainText("部品 1");
  await page.getByRole("tab", { name: "部品" }).click();
  const list = page.getByRole("tabpanel", { name: "部品" });
  await list.getByRole("button", { name: "部品 1" }).click();
  await expect(list).toContainText("2 個");
  // The new one is selected. Its color becomes the one of all.
  await page.getByRole("tab", { name: "レイヤー" }).click();
  await page.getByRole("tabpanel", { name: "レイヤー" }).getByRole("button", { name: /^四角形/ }).first().click();
  await format(page).getByRole("region", { name: "塗り" }).locator("input[maxlength=\"7\"]").fill("#FF5798");
  await page.getByRole("tab", { name: "部品" }).click();
  await format(page).getByRole("button", { name: "ほかの 1 個にも反映" }).click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: "test-results/reuse-component.png" });
  await page.getByRole("tab", { name: "レイヤー" }).click();
  await page.getByRole("tabpanel", { name: "レイヤー" }).getByRole("button", { name: /^四角形/ }).last().click();
  await expect(format(page).getByRole("region", { name: "塗り" }).locator("input[maxlength=\"7\"]")).toHaveValue("#FF5798");
  expect((await field(page, "X").inputValue()).slice(0, 2)).toMatch(/19|20/);
  await format(page).getByRole("button", { name: "切り離す" }).click();
  await expect(format(page).getByRole("region", { name: "部品" })).toHaveCount(0);
});

test("shows a master below every slide", async ({ page }) => {
  await page.getByRole("button", { name: "スライドを追加", exact: true }).click();
  await page.getByRole("button", { name: "新しいマスター" }).click();
  await expect(page.getByText("マスターを編集中(まだ使われていません)")).toBeVisible();
  await rectangle(page, 0, 0, 1900, 120);
  await page.keyboard.press("Escape");
  await format(page).getByRole("region", { name: "背景" }).locator("input[maxlength=\"7\"]").fill("#FFF3D6");
  await page.getByRole("button", { name: "すべてのスライドに使う" }).click();
  await expect(page.getByText("スライド 2 枚で使用")).toBeVisible();
  await page.waitForTimeout(500);
  await page.screenshot({ path: "test-results/reuse-master.png" });
  await page.getByRole("button", { name: "スライドに戻る" }).click();
  await page.getByRole("button", { name: /\(2\/2\)$/ }).click();
  await rectangle(page, 700, 400, 300, 300);
  await page.waitForTimeout(500);
  await page.screenshot({ path: "test-results/reuse-slide.png" });
  // The objects of the master belong to the master.
  await page.keyboard.press("Control+a");
  await page.getByRole("tab", { name: "レイヤー" }).click();
  await expect(page.getByRole("tabpanel", { name: "レイヤー" }).getByRole("listitem")).toHaveCount(1);
  await page.keyboard.press("F5");
  await page.waitForTimeout(800);
  await page.screenshot({ path: "test-results/reuse-present.png" });
  await page.keyboard.press("Escape");
});
