import { expect, test, type Page } from "@playwright/test";
import { on } from "./canvas";

const bar = (page: Page) => page.getByRole("group", { name: "選択したものの操作" });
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

test("keeps the tools for the selection in one place", async ({ page }) => {
  await expect(bar(page)).toHaveCount(0);
  await page.mouse.click(...(await on(page, 459, 622)));
  const place = await centre(page, "太字");
  await page.screenshot({ path: "test-results/bar-text.png" });
  const size = bar(page).getByRole("textbox", { name: "文字サイズ" });
  await bar(page).getByRole("button", { name: "文字を大きく" }).click();
  await expect(size).toHaveValue("144");
  await bar(page).getByRole("button", { name: "色" }).click();
  await page.screenshot({ path: "test-results/bar-color.png" });
  await page.getByRole("button", { name: "#FF5798" }).last().click();
  await bar(page).getByRole("button", { name: "色" }).click();
  await expect(page.getByRole("button", { name: "#FF5798" }).last()).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await expect(size).toHaveValue("128");
  await size.fill("90");
  await page.keyboard.press("Enter");
  await expect(size).toHaveValue("90");
  // Neither dragging nor another object of the same kind moves the tools.
  await page.mouse.move(...(await on(page, 459, 600)));
  await page.mouse.down();
  await page.mouse.move(...(await on(page, 550, 660)), { steps: 4 });
  expect(await centre(page, "太字")).toEqual(place);
  await page.mouse.up();
});

test("resizes by any part of an edge and zooms with the wheel", async ({ page }) => {
  await page.getByRole("button", { name: "書式", exact: true }).click();
  await page.keyboard.press("r");
  await page.mouse.move(...(await on(page, 317, 114)));
  await page.mouse.down();
  await page.mouse.move(...(await on(page, 790, 397)), { steps: 4 });
  await page.mouse.up();
  await page.screenshot({ path: "test-results/bar-shape.png" });
  const width = page.getByRole("textbox", { name: "幅", exact: true });
  const before = Number(await width.inputValue());
  await page.mouse.move(...(await on(page, 797, 184)));
  await page.mouse.down();
  await page.mouse.move(...(await on(page, 939, 184)), { steps: 4 });
  await page.mouse.up();
  expect(Number(await width.inputValue())).toBeGreaterThan(before + 90);

  const zoom = page.getByText(/^\d+%$/).first();
  const percent = Number.parseInt((await zoom.textContent()) ?? "", 10);
  await page.mouse.move(...(await on(page, 742, 681)));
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

test("adds text with a double click and pans with the space bar after using a panel", async ({ page }) => {
  await page.mouse.dblclick(...(await on(page, 317, 965)));
  await page.keyboard.type("追加した文字");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "太字" })).toBeVisible();
  await page.getByRole("tab", { name: "レイヤー" }).click();
  const layers = page.getByRole("tabpanel", { name: "レイヤー" }).getByRole("listitem");
  await expect(layers.first()).toContainText("追加した文字");

  await page.getByRole("button", { name: "書式", exact: true }).click();
  const canvas = page.getByTestId("canvas");
  await page.keyboard.down("Space");
  await expect(canvas).toHaveCSS("cursor", "grab");
  await page.keyboard.up("Space");
  await expect(canvas).not.toHaveCSS("cursor", "grab");
  // With the keyboard, the space bar still presses the focused button.
  await page.keyboard.press("Tab");
  await page.keyboard.down("Space");
  await expect(canvas).not.toHaveCSS("cursor", "grab");
  await page.keyboard.up("Space");
});

test("copies and pastes from the menu, at the pointer", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "書式", exact: true }).click();
  await page.mouse.click(...(await on(page, 1688, 208)), { button: "right" });
  await page.screenshot({ path: "test-results/menu.png" });
  await page.getByRole("menuitem", { name: "コピー" }).click();
  await page.mouse.click(...(await on(page, 317, 965)), { button: "right" });
  await page.getByRole("menuitem", { name: "貼り付け" }).click();
  await page.getByRole("tab", { name: "レイヤー" }).click();
  await expect(page.getByRole("tabpanel", { name: "レイヤー" }).getByRole("listitem")).toHaveCount(4);
  const x = Number(await page.getByRole("textbox", { name: "X", exact: true }).inputValue());
  const width = Number(await page.getByRole("textbox", { name: "幅", exact: true }).inputValue());
  expect(Math.abs(x + width / 2 - 317)).toBeLessThan(4);
  // Something newer in the clipboard wins.
  await page.evaluate(() => navigator.clipboard.writeText("よその文字"));
  await page.mouse.click(...(await on(page, 317, 1012)), { button: "right" });
  await page.getByRole("menuitem", { name: "貼り付け" }).click();
  await expect(page.getByRole("tabpanel", { name: "レイヤー" }).getByRole("listitem").first()).toContainText("よその文字");
});

test("snaps to the edge of the slide while drawing", async ({ page }) => {
  await page.getByRole("button", { name: "書式", exact: true }).click();
  await page.keyboard.press("r");
  await page.mouse.move(...(await on(page, 7, 7)));
  await page.mouse.down();
  await page.mouse.move(...(await on(page, 506, 397)), { steps: 4 });
  await page.mouse.up();
  await expect(page.getByRole("textbox", { name: "X", exact: true })).toHaveValue("0");
  await expect(page.getByRole("textbox", { name: "Y", exact: true })).toHaveValue("0");
});

test("keeps new text on the slide", async ({ page }) => {
  await page.mouse.dblclick(...(await on(page, 1700, 900)));
  await page.keyboard.type("端に置いた文字");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "書式", exact: true }).click();
  const value = async (name: string) => Number(await page.getByRole("textbox", { name, exact: true }).inputValue());
  expect((await value("X")) + (await value("幅"))).toBeLessThan(1920);
});
