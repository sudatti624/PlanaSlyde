import { expect, test, type Page } from "@playwright/test";

let errors: string[];
test.beforeEach(({ page }) => {
  errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
});
test.afterEach(() => expect(errors).toEqual([]));

const order = (page: Page) => page.getByRole("list", { name: "再生する順番" }).getByRole("listitem");
const preset = (page: Page, name: string) => page.getByRole("group", { name: "動きの種類" }).getByRole("button", { name, exact: true }).click();
const stage = (page: Page) => page.getByRole("dialog", { name: "発表" });
const poses = (page: Page) => page.evaluate(() => (window as unknown as { __planaRenderer: { poses: unknown } }).__planaRenderer.poses !== null);

/** Two presses at the same moment, so that the second one always meets the movement started by the first. */
const pressTwice = (page: Page, key: string) =>
  page.evaluate((k) => [0, 1].forEach(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }))), key);

/** Remembers whether a preview has started, however short it was. */
const watchPreview = async (page: Page) => {
  await page.evaluate(() => new MutationObserver((_, o) => {
    if (![...document.querySelectorAll("button")].some((b) => b.textContent === "停止")) return;
    document.body.dataset.previewed = "yes";
    o.disconnect();
  }).observe(document.body, { childList: true, subtree: true, characterData: true }));
  return () => page.evaluate(() => document.body.dataset.previewed === "yes");
};

/** Remembers whether the camera or the slides have moved, however few pictures were drawn of it. */
const watchMoving = async (page: Page) => {
  await page.evaluate(() => new MutationObserver((changes, o) => {
    if (!document.querySelector("[data-moving=true]") && !changes.some((c) => c.oldValue === "true")) return;
    document.body.dataset.moved = "yes";
    o.disconnect();
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-moving"], attributeOldValue: true }));
  return () => page.evaluate(() => document.body.dataset.moved === "yes");
};

async function open(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "パステル" }).click();
  await page.getByRole("button", { name: "動き", exact: true }).click();
  await expect(page.getByText("オブジェクトを選ぶと、動きを付けられます。")).toBeVisible();
}
/** Selects by the layer list, which does not depend on positions. */
async function pick(page: Page, index: number) {
  await page.getByRole("tab", { name: "レイヤー" }).click();
  await page.getByRole("tabpanel", { name: "レイヤー" }).getByRole("listitem").nth(index).getByRole("button").first().click();
}

test("adds, adjusts, orders and removes animations", async ({ page }) => {
  await open(page);
  await pick(page, 1);
  const previewed = await watchPreview(page);
  await preset(page, "スライド");
  await expect(order(page)).toHaveCount(1);
  await expect.poll(previewed).toBe(true); // Shows the result at once.
  await expect.poll(() => poses(page)).toBe(false);

  await page.getByRole("textbox", { name: "時間", exact: true }).fill("1.5");
  await page.keyboard.press("Enter");
  await page.getByRole("group", { name: "開始" }).getByRole("button", { name: "続けて" }).click();
  await page.getByRole("group", { name: "緩急" }).first().getByRole("button", { name: "バネ" }).click();
  await expect(page.getByRole("slider", { name: "弾み" })).toBeVisible();
  await page.screenshot({ path: "test-results/motion-settings.png" });

  await pick(page, 0);
  await page.getByRole("button", { name: "強調" }).click();
  await preset(page, "漂う");
  await expect(page.getByRole("switch", { name: "ずっと繰り返す" })).toBeChecked();
  await expect(order(page)).toHaveCount(2);
  await page.getByRole("button", { name: "前へ", exact: true }).click();
  await expect(order(page).first()).toContainText("漂う");

  // Delete in the list removes the animation, not the object.
  await order(page).first().getByRole("button").first().focus();
  await page.keyboard.press("Delete");
  await expect(order(page)).toHaveCount(1);
  await expect(page.getByRole("tabpanel", { name: "レイヤー" }).getByRole("listitem")).toHaveCount(3);
  await page.keyboard.press("Control+z");
  await expect(order(page)).toHaveCount(2);
});

test("edits on the timeline and with keyframes", async ({ page }) => {
  await open(page);
  await pick(page, 1);
  await preset(page, "画面外から");
  await pick(page, 0);
  await preset(page, "ワイプ");
  await page.getByRole("button", { name: "タイムライン", exact: true }).click();
  const timeline = page.getByRole("region", { name: "タイムライン" });
  const bar = timeline.getByRole("button", { name: /ワイプ/ });
  const before = await bar.boundingBox();
  if (!before) throw new Error();
  await page.mouse.move(before.x + 12, before.y + 8);
  await page.mouse.down();
  await page.mouse.move(before.x + 72, before.y + 8, { steps: 5 });
  await page.mouse.up();
  await expect(page.getByRole("textbox", { name: "待ち時間" })).not.toHaveValue("0");
  const delayed = Number(await page.getByRole("textbox", { name: "待ち時間" }).inputValue());

  const box = await bar.boundingBox();
  if (!box) throw new Error();
  await page.mouse.move(box.x + box.width - 3, box.y + 8);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width + 50, box.y + 8, { steps: 5 });
  await page.mouse.up();
  expect(Number(await page.getByRole("textbox", { name: "時間", exact: true }).inputValue())).toBeGreaterThan(0.7);
  expect(Number(await page.getByRole("textbox", { name: "待ち時間" }).inputValue())).toBe(delayed);

  // The ruler shows any moment and stays there until the canvas is used.
  const ruler = await timeline.getByRole("slider", { name: "再生位置" }).boundingBox();
  if (!ruler) throw new Error();
  await page.mouse.click(ruler.x + (box.x - ruler.x) + 20, ruler.y + 10);
  expect(await poses(page)).toBe(true);
  await page.waitForTimeout(300);
  await page.screenshot({ path: "test-results/motion-timeline.png" });
  await page.keyboard.press("Escape");
  expect(await poses(page)).toBe(false);

  await page.getByRole("button", { name: "キーフレームで編集" }).click();
  await page.getByRole("button", { name: "詳細設定" }).last().click();
  const track = page.getByRole("group", { name: "右を隠す" }).or(page.getByRole("group", { name: "左を隠す" }));
  await expect(track.getByRole("textbox")).toHaveCount(4);
  await track.getByRole("button", { name: /キーを追加/ }).click();
  await expect(track.getByRole("textbox")).toHaveCount(6);
  await page.getByRole("button", { name: "項目を追加" }).click();
  await page.getByRole("menuitem", { name: "不透明度" }).click();
  await expect(page.getByRole("group", { name: "不透明度" }).getByRole("textbox")).toHaveCount(4);
  await page.screenshot({ path: "test-results/motion-keyframes.png" });
});

test("presents step by step and goes back", async ({ page }) => {
  await open(page);
  await pick(page, 1);
  await preset(page, "スライド");
  await page.getByRole("group", { name: "開始" }).getByRole("button", { name: "続けて" }).click();
  await pick(page, 0);
  await preset(page, "ワイプ");
  await page.keyboard.press("F5");
  const s = stage(page);
  await expect(s).toHaveAttribute("data-animating", "false");
  await expect(s).toHaveAttribute("data-step", "0");
  await page.screenshot({ path: "test-results/motion-present-0.png" });
  await page.keyboard.press("ArrowRight");
  await expect(s).toHaveAttribute("data-step", "1");
  await expect(s).toHaveAttribute("data-animating", "false");
  await page.screenshot({ path: "test-results/motion-present-1.png" });

  const frames = () => page.evaluate(() => (window as unknown as { __planaPlayer: { frames: number } }).__planaPlayer.frames);
  const idle = await frames();
  await page.waitForTimeout(500);
  expect(await frames()).toBe(idle);

  await page.keyboard.press("ArrowLeft");
  await expect(s).toHaveAttribute("data-step", "0");
  await pressTwice(page, "ArrowRight"); // The second press skips to the end of the step.
  await expect(s).toHaveAttribute("data-animating", "false");
  await expect(s).toHaveAttribute("data-step", "1");
  await page.keyboard.press("ArrowRight");
  await expect(page.getByText("発表は終わりです")).toBeVisible();
});

const wholeTime = (page: Page, seconds: string) => page.getByRole("textbox", { name: "時間", exact: true }).fill(seconds);

test("moves a text letter by letter, and keeps the motion for later", async ({ page }) => {
  await open(page);
  await pick(page, 0);
  await preset(page, "スライド");
  await page.getByRole("group", { name: "動かす単位" }).getByRole("button", { name: "文字" }).click();
  await wholeTime(page, "4");
  await page.keyboard.press("Tab");
  await page.waitForTimeout(300);
  await page.getByRole("button", { name: "プレビュー", exact: true }).click();
  await page.waitForTimeout(1800);
  await page.screenshot({ path: "test-results/motion-letters.png" });
  await expect.poll(() => poses(page), { timeout: 8000 }).toBe(false);

  await page.getByRole("button", { name: "この動きを保存" }).click();
  await page.getByRole("textbox", { name: "動きの名前" }).fill("文字が順番に");
  await page.keyboard.press("Enter");
  await pick(page, 1);
  await page.getByRole("list", { name: "保存した動き" }).getByRole("button", { name: "文字が順番に", exact: true }).click();
  await expect(order(page)).toHaveCount(2);
  await expect(page.getByRole("group", { name: "動かす単位" }).getByRole("button", { name: "文字" })).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await page.getByRole("button", { name: "パステル" }).click();
  await pick(page, 2);
  await page.getByRole("button", { name: "削除: 文字が順番に" }).click();
  await expect(page.getByRole("list", { name: "保存した動き" })).toHaveCount(0);
});

test("draws and recolors a shape, and copies its motion", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "白紙" }).click();
  await page.getByRole("button", { name: /\(1\/1\)$/ }).locator("canvas").waitFor();
  await page.getByRole("button", { name: "動き", exact: true }).click();
  for (const x of [400, 800]) {
    await page.keyboard.press("Escape");
    await page.keyboard.press("o");
    await page.mouse.click(x, 350);
  }
  await preset(page, "線を描く");
  await wholeTime(page, "4");
  await page.keyboard.press("Tab");
  await order(page).first().getByRole("button").first().click();
  await page.getByRole("button", { name: "強調" }).click();
  await preset(page, "色を変える");
  await page.getByRole("group", { name: "開始" }).getByRole("button", { name: "同時" }).click();
  await wholeTime(page, "4");
  await page.keyboard.press("Tab");
  await order(page).nth(1).getByRole("button").first().click();
  await page.getByRole("button", { name: "動きをコピー" }).click();
  await pick(page, 1);
  await page.getByRole("button", { name: "貼り付け" }).click();
  await expect(order(page)).toHaveCount(4);
  // Pasting shows the result at once.
  await page.waitForTimeout(1700);
  await page.screenshot({ path: "test-results/motion-draw.png" });
});

test("turns one slide into the next", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: /\(1\/1\)$/ }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "複製" }).click();
  await pick(page, 0);
  await page.getByRole("button", { name: "書式", exact: true }).click();
  await page.getByRole("region", { name: "位置とサイズ" }).getByRole("textbox", { name: "Y", exact: true }).fill("760");
  await page.getByRole("region", { name: "位置とサイズ" }).getByRole("textbox", { name: "回転", exact: true }).fill("-12");
  await page.keyboard.press("Tab");
  await page.getByRole("button", { name: "フロー", exact: true }).click();
  await page.getByRole("tabpanel", { name: "スライド" }).getByRole("button", { name: /\(1\/2\)$/ }).click();
  await page.getByRole("region", { name: "次のスライド" }).getByRole("listitem").getByRole("button").click();
  await page.getByRole("group", { name: "切り替え効果" }).getByRole("button", { name: "モーフィング" }).click();
  await page.getByRole("textbox", { name: "時間", exact: true }).fill("4");
  await page.keyboard.press("Tab");
  const moved = await watchMoving(page);
  await page.getByRole("button", { name: "プレビュー" }).click();
  await expect.poll(moved).toBe(true);
  await page.waitForTimeout(1900);
  await page.screenshot({ path: "test-results/motion-morph.png" });
  await expect(stage(page)).toHaveCount(0, { timeout: 8000 });
});
