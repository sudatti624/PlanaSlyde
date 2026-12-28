import { expect, test, type Page } from "@playwright/test";

const bar = (page: Page) => page.getByRole("toolbar", { name: "選択したものの操作" });
const centre = async (page: Page, name: string) => {
  const b = await bar(page).getByRole("button", { name, exact: true }).boundingBox();
  if (!b) throw new Error(name);
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};
test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "パステル" }).click();
  await page.getByRole("button", { name: /\(1\/1\)$/ }).locator("canvas").waitFor();
});

test("keeps the frequent actions next to the selection", async ({ page }) => {
  await page.mouse.click(480, 475);
  await expect(bar(page)).toBeVisible();
  for (const name of ["色", "文字を大きく", "太字", "複製"]) {
    const c = await centre(page, name);
    expect(Math.hypot(c.x - 480, c.y - 475), name).toBeLessThan(420);
  }
  await page.screenshot({ path: "test-results/bar-text.png" });
  await bar(page).getByRole("button", { name: "文字を大きく" }).click();
  await expect(bar(page).getByText("144", { exact: true })).toBeVisible();
  await bar(page).getByRole("button", { name: "色" }).click();
  await page.screenshot({ path: "test-results/bar-color.png" });
  await page.getByRole("button", { name: "#FF5798" }).last().click();
  await expect(page.getByRole("textbox", { name: "色" }).last()).toHaveValue("#FF5798");
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await expect(bar(page).getByText("128", { exact: true })).toBeVisible();
  // Out of the way while dragging.
  await page.mouse.move(480, 475);
  await page.mouse.down();
  await page.mouse.move(520, 500, { steps: 4 });
  await expect(bar(page)).toHaveCount(0);
  await page.mouse.up();
  await expect(bar(page)).toBeVisible();
});

test("resizes by any part of an edge and zooms with the wheel", async ({ page }) => {
  await page.getByRole("tab", { name: "レイアウト" }).click();
  await page.keyboard.press("r");
  await page.mouse.move(420, 260);
  await page.mouse.down();
  await page.mouse.move(620, 380, { steps: 4 });
  await page.mouse.up();
  await page.screenshot({ path: "test-results/bar-shape.png" });
  const width = page.getByRole("textbox", { name: "幅", exact: true });
  const before = Number(await width.inputValue());
  await page.mouse.move(623, 290);
  await page.mouse.down();
  await page.mouse.move(683, 290, { steps: 4 });
  await page.mouse.up();
  expect(Number(await width.inputValue())).toBeGreaterThan(before + 90);

  const zoom = page.getByText(/^\d+%$/).first();
  const percent = Number.parseInt((await zoom.textContent()) ?? "", 10);
  await page.mouse.move(600, 500);
  await page.mouse.wheel(0, -200);
  await expect.poll(async () => Number.parseInt((await zoom.textContent()) ?? "", 10)).toBeGreaterThan(percent);
});

test("reorders slides and layers by dragging", async ({ page }) => {
  const slides = page.getByRole("tabpanel", { name: "スライド" }).getByRole("listitem");
  await page.getByRole("button", { name: "スライドを追加", exact: true }).click();
  await page.getByRole("button", { name: "スライドを追加", exact: true }).click();
  await expect(slides).toHaveCount(3);
  await slides.nth(2).getByRole("button").dragTo(slides.nth(0).getByRole("button"), { targetPosition: { x: 60, y: 5 } });
  await expect(slides.nth(0).getByRole("button")).toHaveAccessibleName("スライド 3 (1/3)");
  await slides.nth(1).getByRole("button").click();
  await page.getByRole("tab", { name: "レイヤー" }).click();
  const layers = page.getByRole("tabpanel", { name: "レイヤー" }).getByRole("listitem");
  await expect(layers.first()).toContainText("本文");
  await layers.nth(2).getByRole("button").first().dragTo(layers.nth(0).getByRole("button").first(), { targetPosition: { x: 40, y: 3 } });
  await expect(layers.first()).toContainText("楕円");
});
