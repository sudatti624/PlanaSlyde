import { expect, test } from "@playwright/test";
import { on } from "./canvas";

test("sets an installed font and remembers which ones are used", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "パステル" }).click();
  await page.getByRole("button", { name: /\(1\/1\)$/ }).locator("canvas").waitFor();
  await page.mouse.click(...(await on(page, 459, 622)));
  const font = page.getByRole("button", { name: /^フォント: / });
  await expect(font).toHaveAccessibleName("フォント: 標準");
  await font.click();
  const search = page.getByRole("combobox", { name: "フォントを検索" });
  await expect(search).toBeFocused();
  await expect(page.getByRole("option")).toHaveText([/^標準/, "Arial", "Georgia", "Times New Roman", "Wingdings"]);
  await page.screenshot({ path: "test-results/fonts.png" });

  // Upper case, full width and spaces do not matter.
  await search.fill("ＴＩＭＥＳnew");
  await expect(page.getByRole("option")).toHaveText(["Times New Roman"]);
  await page.keyboard.press("Enter");
  await expect(font).toHaveAccessibleName("フォント: Times New Roman");
  const drawn = () => page.evaluate(() => JSON.stringify((window as unknown as { __planaRenderer: { scene: { slide: { nodes: { style?: { fontFamily: string } }[] } } } }).__planaRenderer.scene.slide.nodes.map((n) => n.style?.fontFamily)));
  await expect.poll(drawn).toContain("Times New Roman");

  // The editor on top of the canvas looks the same.
  await page.mouse.dblclick(...(await on(page, 459, 622)));
  await expect(page.getByRole("textbox", { name: "テキスト" })).toHaveCSS("font-family", /^"Times New Roman"/);
  await expect(page.getByRole("textbox", { name: "テキスト" })).toBeFocused();
  await page.keyboard.press("Escape");

  await font.click();
  await expect(page.getByRole("group", { name: "このファイルで使用中" }).getByRole("option")).toHaveText(["Times New Roman"]);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(font).toHaveAccessibleName("フォント: Arial");
  await page.keyboard.press("Control+z");
  await expect(font).toHaveAccessibleName("フォント: Times New Roman");
});
