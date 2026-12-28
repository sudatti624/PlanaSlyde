import { expect, test } from "@playwright/test";

test("adds a slide with places for a title and text", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.getByRole("button", { name: "モノクロ" }).click();
  await page.getByRole("button", { name: /\(1\/1\)$/ }).locator("canvas").waitFor();
  await page.getByRole("button", { name: "レイアウトを選んで追加" }).click();
  await page.getByRole("menuitem", { name: "題名と本文" }).click();
  await expect(page.getByRole("button", { name: /\(2\/2\)$/ })).toBeVisible();
  // White letters on the dark background of the slide before.
  await page.screenshot({ path: "test-results/slide-layout.png" });

  // The title is selected. Typing replaces the sample, and two lines stay clear of the text below.
  await page.keyboard.press("Enter");
  const field = page.getByRole("textbox", { name: "テキスト", exact: true });
  await expect(field).toBeFocused();
  await page.keyboard.type("とても長い題名を付けても下の本文に重ならないことを確かめるための題名です");
  await expect(field).toHaveValue(/^とても長い/);
  await page.keyboard.press("Escape");
  await expect(field).toHaveCount(0);
  await page.screenshot({ path: "test-results/slide-layout-title.png" });

  await page.getByRole("tab", { name: "レイヤー" }).click();
  const layers = page.getByRole("tabpanel", { name: "レイヤー" }).getByRole("listitem");
  await expect(layers).toHaveCount(2);

  // One step for the title, one for the whole slide.
  await page.getByRole("tab", { name: "スライド" }).click();
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await expect(page.getByRole("button", { name: /\(1\/1\)$/ })).toBeVisible();
  expect(errors).toEqual([]);
});
