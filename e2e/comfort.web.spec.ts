import { expect, test, type Page } from "@playwright/test";
import { checkPlugins } from "./plugin-steps";

let errors: string[];
test.beforeEach(({ page }) => {
  errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
});
test.afterEach(() => expect(errors).toEqual([]));

async function open(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "パステル" }).click();
  await page.getByRole("button", { name: /\(1\/1\)$/ }).locator("canvas").waitFor();
}
const layers = (page: Page) => page.getByRole("tabpanel", { name: "レイヤー" }).getByRole("listitem");
async function pick(page: Page, index: number) {
  await page.getByRole("tab", { name: "レイヤー" }).click();
  await layers(page).nth(index).getByRole("button").first().click();
}
const search = (page: Page) => page.getByRole("combobox", { name: "コマンドを探す" });

test("finds commands and slides by name", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Control+k");
  await expect(search(page)).toBeFocused();
  await page.screenshot({ path: "test-results/palette.png" });
  await search(page).fill("ellipse");
  await expect(page.getByRole("option")).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect(search(page)).toHaveCount(0);
  await page.mouse.click(700, 300);
  await page.getByRole("tab", { name: "レイヤー" }).click();
  await expect(layers(page)).toHaveCount(4);

  await page.keyboard.press("Control+k");
  await search(page).fill("スライド 追加");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("tab", { name: "スライド" })).toBeVisible();
  await page.getByRole("tab", { name: "スライド" }).click();
  await expect(page.getByRole("button", { name: /\(2\/2\)$/ })).toHaveAttribute("aria-current", "true");
  await page.keyboard.press("Control+k");
  await search(page).fill("スライド 1");
  await page.getByRole("option", { name: /スライド 1\s*スライド 1/ }).click();
  await expect(page.getByRole("button", { name: /\(1\/2\)$/ })).toHaveAttribute("aria-current", "true");
  await page.keyboard.press("Control+k");
  await search(page).fill("zzz");
  await expect(page.getByText("見つかりません")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(search(page)).toHaveCount(0);
});

test("changes shortcuts", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Control+k");
  await search(page).fill("ショートカット");
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "ショートカットキー" });
  await dialog.getByRole("button", { name: "複製: Ctrl+D" }).click();
  await page.keyboard.press("Control+c");
  await expect(dialog.getByRole("status")).toContainText("変更できない");
  await page.keyboard.press("Control+g");
  await expect(dialog.getByRole("status")).toContainText("グループ化");
  await expect(dialog.getByRole("button", { name: "複製: Ctrl+G" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "グループ化: なし" })).toBeVisible();
  await page.screenshot({ path: "test-results/shortcuts.png" });
  await dialog.getByRole("button", { name: "閉じる" }).click();
  await pick(page, 0);
  await page.getByTestId("canvas").focus();
  await page.keyboard.press("Control+d");
  await page.keyboard.press("Control+g");
  await expect(layers(page)).toHaveCount(4);

  await page.reload();
  await page.getByRole("button", { name: "設定" }).click();
  await page.getByRole("button", { name: "ショートカットキー: 設定を開く" }).click();
  await dialog.getByRole("button", { name: "すべて元に戻す" }).click();
  await expect(dialog.getByRole("button", { name: "複製: Ctrl+D" })).toBeVisible();
});

test("follows links and shows hidden objects while presenting", async ({ page, context }) => {
  await open(page);
  await page.getByRole("button", { name: "スライドを追加", exact: true }).click();
  await page.getByRole("tab", { name: "スライド" }).click();
  await page.getByRole("button", { name: /\(1\/2\)$/ }).click();
  await page.getByRole("button", { name: "書式", exact: true }).click();
  const section = page.getByRole("region", { name: "クリックしたとき" });
  // The title leads to the second slide, the circle shows the text.
  await pick(page, 1);
  await section.getByRole("button", { name: "移動" }).click();
  await section.getByRole("button", { name: "移動: 次のスライド" }).click();
  await page.getByRole("menuitem", { name: /スライド 2/ }).click();
  await expect(section.getByRole("button", { name: "移動: スライド 2" })).toBeVisible();
  await pick(page, 2);
  await section.getByRole("button", { name: "表示" }).click();
  await section.getByRole("button", { name: "表示を切り替えるもの" }).click();
  await page.getByRole("menuitemcheckbox", { name: "本文" }).click();
  await page.keyboard.press("Escape");
  await expect(section.getByRole("button", { name: "表示を切り替えるもの" })).toHaveText("本文");
  await section.scrollIntoViewIfNeeded();
  await page.screenshot({ path: "test-results/action.png" });
  await layers(page).nth(0).hover();
  await layers(page).nth(0).getByRole("button", { name: /非表示|隠す/ }).click();

  await page.getByRole("button", { name: "発表", exact: true }).click();
  const stage = page.getByRole("dialog", { name: "発表" });
  await expect(stage).toHaveAttribute("data-moving", "false");
  const first = await stage.getAttribute("data-slide");
  const size = page.viewportSize() ?? { width: 0, height: 0 };
  // The slide fills the width of the window.
  const at = (x: number, y: number): [number, number] => {
    const scale = Math.min(size.width / 1920, size.height / 1080);
    return [(size.width - 1920 * scale) / 2 + x * scale, (size.height - 1080 * scale) / 2 + y * scale];
  };
  const shown = () => page.evaluate(() => {
    const player = (window as unknown as { __planaPlayer: { last: { poses: Map<string, Map<string, { visible: boolean }>> } } }).__planaPlayer;
    return [...player.last.poses.values()].flatMap((p) => [...p.values()].map((x) => x.visible));
  });
  expect(await shown()).toContain(false);
  await page.mouse.click(...at(1650, 200));
  await expect.poll(shown).not.toContain(false);
  expect(await stage.getAttribute("data-slide")).toBe(first);
  await page.screenshot({ path: "test-results/link.png" });
  await page.mouse.click(...at(400, 620));
  await expect(stage).not.toHaveAttribute("data-slide", first ?? "");
  await page.keyboard.press("Escape");

  await pick(page, 1);
  await section.getByRole("button", { name: "Web" }).click();
  await section.getByRole("textbox", { name: "アドレス" }).fill("javascript:alert(1)");
  await page.keyboard.press("Enter");
  await expect(section.getByRole("alert")).toBeVisible();
  await section.getByRole("textbox", { name: "アドレス" }).fill("localhost/page");
  await page.keyboard.press("Enter");
  await expect(section.getByRole("textbox", { name: "アドレス" })).toHaveValue("https://localhost/page");
  await context.route("https://localhost/**", (route) => route.fulfill({ body: "ok" }));
  await page.getByRole("button", { name: "発表", exact: true }).click();
  await expect(stage).toHaveAttribute("data-moving", "false");
  const popup = context.waitForEvent("page");
  await page.mouse.click(...at(400, 620));
  expect((await popup).url()).toBe("https://localhost/page");
});

test("runs plugins within their permissions, as one step", async ({ page }) => {
  await open(page);
  await checkPlugins(page);
  // They are still there after a restart.
  await page.reload();
  await page.getByRole("button", { name: "パステル" }).click();
  await page.getByRole("button", { name: /\(1\/1\)$/ }).locator("canvas").waitFor();
  await page.keyboard.press("Control+k");
  await search(page).fill("目次");
  await expect(page.getByRole("option", { name: "目次を作る" })).toBeVisible();
  errors = errors.filter((e) => !e.includes("ToolError"));
});
