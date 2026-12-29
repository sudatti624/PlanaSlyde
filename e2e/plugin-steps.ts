import { expect, type Page } from "@playwright/test";

const run = async (page: Page, command: string) => {
  await page.keyboard.press("Control+k");
  await page.getByRole("combobox", { name: "コマンドを探す" }).fill(command);
  await page.getByRole("option", { name: command }).click();
};
const add = async (page: Page, file: string | { name: string; mimeType: string; buffer: Buffer }) => {
  await page.getByRole("dialog").locator('input[type="file"]').setInputFiles(file);
};
const TROUBLE = `/* planaslyde-plugin { "api": 1, "id": "trouble", "name": "困りもの", "version": "2", "permissions": ["read", "slides"],
  "commands": [{ "id": "fail", "name": "途中で失敗" }, { "id": "wait", "name": "終わらない" }, { "id": "peek", "name": "許可の外" }] } */
async function run(command) {
  await plana.call("add_slides", { slides: [{ name: "途中" }] });
  if (command === "wait") await new Promise(() => {});
  if (command === "peek") await plana.call("save_project");
  throw new Error("わざと失敗");
}`;

/** Expects an open presentation with one slide. The same in the browser and in the application. */
export async function checkPlugins(page: Page): Promise<void> {
  await page.getByRole("button", { name: "設定", exact: true }).click();
  await page.getByRole("button", { name: "プラグイン: 設定を開く" }).click();
  await add(page, { name: "x.js", mimeType: "text/javascript", buffer: Buffer.from("alert(1)") });
  await expect(page.getByRole("alert").filter({ hasText: "追加できませんでした" })).toBeVisible();
  await add(page, "docs/plugins/contents.js");
  await expect(page.getByText("このプラグインに許可すること")).toBeVisible();
  await expect(page.getByRole("dialog").getByRole("listitem")).toHaveText(["内容の読み取り", "スライドの作成と変更"]);
  await page.screenshot({ path: "test-results/plugin-review.png" });
  await page.getByRole("button", { name: "許可して追加" }).click();
  await add(page, { name: "t.js", mimeType: "text/javascript", buffer: Buffer.from(TROUBLE) });
  await page.getByRole("button", { name: "許可して追加" }).click();
  await page.screenshot({ path: "test-results/plugins.png" });
  await page.getByRole("button", { name: "閉じる" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  const last = (n: number) => page.getByRole("button", { name: new RegExp(`\\(${n}/${n}\\)$`) });
  await run(page, "目次を作る");
  await expect(page.getByText("目次: 1 枚の目次を作りました。")).toBeVisible();
  await expect(last(2)).toBeVisible();
  await page.screenshot({ path: "test-results/plugin-done.png" });
  await page.keyboard.press("Control+z");
  await expect(last(1)).toBeVisible();

  // Failures leave nothing behind.
  await run(page, "途中で失敗");
  await expect(page.getByText("困りもの: わざと失敗")).toBeVisible();
  await expect(last(1)).toBeVisible();
  await run(page, "許可の外");
  await expect(page.getByText(/save_project needs the permission/)).toBeVisible();
  await expect(last(1)).toBeVisible();
  await run(page, "終わらない");
  await expect(last(2)).toBeVisible();
  await page.getByRole("button", { name: "止める" }).click();
  await expect(last(1)).toBeVisible();
  await expect(page.getByRole("button", { name: "止める" })).toHaveCount(0);
}
