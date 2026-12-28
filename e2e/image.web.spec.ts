import { expect, test } from "@playwright/test";
import { on } from "./canvas";
import { addPicture } from "./pictures";

test("opens the details of a picture with a double click and rounds its corners", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "白紙" }).click();
  await page.getByRole("button", { name: /\(1\/1\)$/ }).locator("canvas").waitFor();
  await addPicture(page);
  const panel = page.getByRole("complementary", { name: "書式" });
  const corner = page.getByRole("group", { name: "選択したものの操作" }).getByRole("button", { name: "角丸" });
  await expect(corner).toBeVisible();
  await expect(panel).toHaveCount(0);
  await page.mouse.dblclick(...(await on(page, 960, 540)));
  await expect(panel).toBeVisible();
  const round = panel.getByRole("group", { name: "角丸" }).getByRole("button", { name: "丸め" });
  await round.click();
  await expect(round).toHaveAttribute("aria-pressed", "true");
  await page.waitForTimeout(300);
  await page.screenshot({ path: "test-results/image-details.png" });
  await panel.getByRole("button", { name: "閉じる" }).click();

  // The same is within reach without the panel.
  await corner.click();
  await page.getByRole("dialog").getByRole("button", { name: "最大" }).click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: "test-results/image-corners.png" });
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
  await corner.click();
  await expect(page.getByRole("dialog").getByRole("button", { name: "丸め" })).toHaveAttribute("aria-pressed", "true");
});
