import { expect, test, type Page } from "@playwright/test";
import { on } from "./canvas";

const canvas = (page: Page) => page.getByTestId("canvas");

/** Fails the test on anything the app reports as an error. */
function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  return errors;
}

async function openEditor(page: Page, template = "白紙") {
  await page.goto("/");
  await page.getByRole("button", { name: template }).click();
  await expect(page.getByRole("button", { name: "スライド 1 (1/1)" }).locator("canvas")).toBeVisible();
}

async function drag(page: Page, from: [number, number], to: [number, number]) {
  const [start, end] = [await on(page, ...from), await on(page, ...to)];
  await page.mouse.move(...start);
  await page.mouse.down();
  await page.mouse.move((start[0] + end[0]) / 2, (start[1] + end[1]) / 2, { steps: 4 });
  await page.mouse.move(...end, { steps: 4 });
  await page.mouse.up();
}

async function drawShape(page: Page, key: string, from: [number, number], to: [number, number]) {
  await page.keyboard.press(key);
  await drag(page, from, to);
}

const layers = (page: Page) => page.getByRole("tabpanel", { name: "レイヤー" }).getByRole("listitem");
const field = (page: Page, name: string) => page.getByRole("textbox", { name, exact: true });

let errors: string[];
test.beforeEach(({ page }) => {
  errors = watchErrors(page);
});
test.afterEach(() => expect(errors).toEqual([]));

test("home screen", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("シンプルに始めて、自由に描く。");
  await page.screenshot({ path: "test-results/home.png" });
  await page.getByRole("button", { name: "カスタム" }).click();
  await field(page, "幅").fill("1000");
  await field(page, "高さ").fill("1000");
  await page.getByRole("button", { name: "モノクローム" }).click();
  await expect(canvas(page)).toBeVisible();
});

test("draws, moves, resizes and rotates with undo", async ({ page }) => {
  await openEditor(page);
  await page.getByRole("tab", { name: "レイヤー" }).click();
  await page.getByRole("button", { name: "書式", exact: true }).click();
  await drawShape(page, "r", [506, 208], [979, 445]);
  await expect(layers(page)).toHaveCount(1);
  const x = Number(await field(page, "X").inputValue());
  const width = Number(await field(page, "幅").inputValue());

  await drag(page, [742, 326], [837, 409]);
  expect(Number(await field(page, "X").inputValue())).toBeGreaterThan(x);
  await page.keyboard.press("Control+z");
  await expect(field(page, "X")).toHaveValue(String(x));

  await drag(page, [979, 445], [1121, 539]);
  expect(Number(await field(page, "幅").inputValue())).toBeGreaterThan(width);
  await field(page, "回転").fill("30");
  await page.keyboard.press("Enter");
  await expect(field(page, "回転")).toHaveValue("30");

  await page.mouse.click(...(await on(page, 270, 917)));
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Control+d");
  await expect(layers(page)).toHaveCount(2);
  await page.keyboard.press("Delete");
  await expect(layers(page)).toHaveCount(1);
  for (let i = 0; i < 5; i++) await page.keyboard.press("Control+z");
  await expect(layers(page)).toHaveCount(0);
  await page.keyboard.press("Control+Shift+z");
  await expect(layers(page)).toHaveCount(1);
});

test("Escape cancels a drag", async ({ page }) => {
  await openEditor(page);
  await page.getByRole("button", { name: "書式", exact: true }).click();
  await drawShape(page, "o", [506, 208], [861, 563]);
  const x = await field(page, "X").inputValue();
  await page.mouse.move(...(await on(page, 683, 385)));
  await page.mouse.down();
  await page.mouse.move(...(await on(page, 979, 445)), { steps: 5 });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(field(page, "X")).toHaveValue(x);
});

test("edits Japanese text as one undo step", async ({ page }) => {
  await openEditor(page);
  await page.getByRole("tab", { name: "レイヤー" }).click();
  await page.keyboard.press("t");
  await drag(page, [317, 114], [1121, 208]);
  const editor = page.getByRole("textbox", { name: "テキスト" });
  await expect(editor).toBeFocused();
  await page.keyboard.insertText("「日本語」の禁則処理、そしてPlanaSlydeという長い文章の折り返しを確認します。");
  await page.keyboard.press("Escape");
  await expect(editor).toHaveCount(0);
  await expect(layers(page)).toHaveText([/日本語/]);

  await page.mouse.dblclick(...(await on(page, 459, 149)));
  await expect(editor).toBeFocused();
  await page.keyboard.insertText("変更後");
  await page.keyboard.press("Escape");
  await expect(layers(page)).toHaveText([/変更後/]);
  await page.keyboard.press("Control+z");
  await expect(layers(page)).toHaveText([/日本語/]);
  await page.keyboard.press("Control+z");
  await expect(layers(page)).toHaveCount(0);
});

test("wraps the same way while editing and on the canvas", async ({ page }) => {
  await openEditor(page);
  await page.getByRole("button", { name: "書式", exact: true }).click();
  await page.keyboard.press("t");
  await drag(page, [317, 114], [766, 208]);
  const editor = page.getByRole("textbox", { name: "テキスト" });
  const samples = [
    "「日本語」の禁則処理、そしてPlanaSlydeという長い文章の折り返しを確認します。",
    "ショートカットキーを使って、データベースへ保存(ほぞん)します。…そうです!",
    "The quick brown fox jumps over the lazy dog, twice in a row.",
    "行の長さがちょうど同じになるときも、句読点は、ぶら下げません。",
  ];
  for (const sample of samples) {
    await editor.fill(sample);
    await page.evaluate(() => document.fonts.ready);
    const heights = await editor.evaluate((el: HTMLTextAreaElement) => {
      const canvas = el.offsetHeight;
      el.style.height = "0px";
      const dom = el.scrollHeight;
      el.style.height = `${canvas}px`;
      return { canvas, dom };
    });
    expect(heights.canvas, sample).toBeGreaterThan(72);
    expect(heights.dom, sample).toBe(heights.canvas);
  }
});

test("composes text through an input method", async ({ page }) => {
  await openEditor(page);
  await page.getByRole("tab", { name: "レイヤー" }).click();
  await page.keyboard.press("t");
  await page.mouse.click(...(await on(page, 506, 208)));
  await expect(page.getByRole("textbox", { name: "テキスト" })).toBeFocused();
  const cdp = await page.context().newCDPSession(page);
  for (const text of ["に", "にほ", "にほんご"]) await cdp.send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length });
  // Escape belongs to the input method while composing.
  await cdp.send("Input.imeSetComposition", { text: "日本語", selectionStart: 3, selectionEnd: 3 });
  await cdp.send("Input.insertText", { text: "日本語" });
  await expect(page.getByRole("textbox", { name: "テキスト" })).toHaveValue("日本語");
  await page.mouse.click(...(await on(page, 270, 917)));
  await expect(layers(page)).toHaveText(["日本語"]);
});

test("manages slides", async ({ page }) => {
  await openEditor(page, "パステル");
  await page.getByRole("button", { name: "スライドを追加" }).click();
  await expect(page.getByRole("button", { name: "スライド 2 (2/2)" })).toHaveAttribute("aria-current", "true");
  await page.getByRole("button", { name: "スライド 1 (1/2)" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "複製" }).click();
  await expect(page.getByRole("button", { name: "スライド 1のコピー (2/3)" })).toHaveAttribute("aria-current", "true");
  await page.getByRole("button", { name: "スライド 1のコピー (2/3)" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "上へ移動" }).click();
  await expect(page.getByRole("button", { name: "スライド 1のコピー (1/3)" })).toBeVisible();
  await page.getByRole("button", { name: "スライド 1のコピー (1/3)" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "削除" }).click();
  await expect(page.getByRole("button", { name: /^スライド 1 \(1\/2\)/ })).toBeVisible();
});

test("imports images by content and rejects others", async ({ page }) => {
  await openEditor(page);
  await page.getByRole("tab", { name: "レイヤー" }).click();
  const png = await page.evaluate(async () => {
    const c = Object.assign(document.createElement("canvas"), { width: 300, height: 200 });
    const ctx = c.getContext("2d");
    if (!ctx) throw new Error("no context");
    const g = ctx.createLinearGradient(0, 0, 300, 200);
    g.addColorStop(0, "#FF5798");
    g.addColorStop(1, "#FFDE45");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 300, 200);
    return c.toDataURL("image/png").split(",")[1] ?? "";
  });
  const input = page.locator('input[type="file"]');
  await input.setInputFiles({ name: "画像.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
  await expect(layers(page)).toHaveText(["画像.png"]);
  await input.setInputFiles({ name: "fake.png", mimeType: "image/png", buffer: Buffer.from("<svg/>") });
  await expect(page.getByRole("alert")).toContainText("PNG・JPEG・WebP");
  await expect(layers(page)).toHaveCount(1);
});

test("copies between slides", async ({ page }) => {
  await openEditor(page);
  await page.getByRole("tab", { name: "レイヤー" }).click();
  await drawShape(page, "r", [506, 208], [979, 445]);
  await page.keyboard.press("Control+c");
  await page.getByRole("tab", { name: "スライド" }).click();
  await page.getByRole("button", { name: "スライドを追加" }).click();
  await page.getByRole("tab", { name: "レイヤー" }).click();
  await expect(layers(page)).toHaveCount(0);
  await page.keyboard.press("Control+v");
  await expect(layers(page)).toHaveCount(1);
});

test("asks before discarding changes", async ({ page }) => {
  await openEditor(page);
  await drawShape(page, "r", [506, 208], [979, 445]);
  await page.getByRole("button", { name: "メニュー" }).click();
  await page.getByRole("menuitem", { name: "ホームへ戻る" }).click();
  await page.getByRole("button", { name: "キャンセル" }).click();
  await expect(canvas(page)).toBeVisible();
  await page.getByRole("button", { name: "メニュー" }).click();
  await page.getByRole("menuitem", { name: "ホームへ戻る" }).click();
  await page.getByRole("button", { name: "保存しない" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("draws nothing while idle", async ({ page }) => {
  await openEditor(page);
  await drawShape(page, "r", [506, 208], [979, 445]);
  await page.waitForTimeout(500);
  const frames = () => page.evaluate(() => (window as unknown as { __planaRenderer: { frames: number } }).__planaRenderer.frames);
  const before = await frames();
  await page.waitForTimeout(1000);
  expect(await frames()).toBe(before);
});

test("shows the licenses", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "設定", exact: true }).click();
  await page.getByRole("button", { name: "PlanaSlyde について" }).click();
  const dialog = page.getByRole("dialog", { name: "PlanaSlyde について" });
  await expect(dialog).toContainText("https://github.com/sudatti624/PlanaSlyde");
  await dialog.getByRole("button", { name: "使用しているソフトウェアのライセンス" }).click();
  await expect(dialog.getByRole("region")).toContainText("SIL OPEN FONT LICENSE");
  await page.screenshot({ path: "test-results/about.png" });
  await dialog.getByRole("button", { name: "閉じる" }).click();
  await expect(page.getByRole("dialog", { name: "設定" })).toBeVisible();
});

test("works in English without background effects", async ({ page }) => {
  await openEditor(page, "パステル");
  await page.getByRole("button", { name: "設定", exact: true }).click();
  await page.getByRole("switch").click();
  await page.getByRole("button", { name: "English" }).click();
  await expect(page.getByRole("dialog", { name: "Settings" })).toBeVisible();
  await page.screenshot({ path: "test-results/settings-en.png" });
  await page.getByRole("button", { name: "Close" }).click();
  await page.mouse.click(...(await on(page, 459, 634)));
  await page.getByRole("button", { name: "Format", exact: true }).click();
  await page.getByRole("button", { name: "Advanced" }).first().click();
  await expect(page.getByRole("region", { name: "Text", exact: true })).toBeVisible();
  await page.waitForTimeout(300);
  await page.screenshot({ path: "test-results/editor-en.png" });
});

test("looks right with a filled slide", async ({ page }) => {
  await openEditor(page, "パステル");
  await drawShape(page, "r", [317, 114], [837, 445]);
  await page.getByRole("button", { name: "書式", exact: true }).click();
  await page.getByRole("button", { name: "#8068F5 – #FF5798" }).click();
  await drawShape(page, "o", [648, 303], [979, 634]);
  await page.getByRole("button", { name: "詳細設定" }).first().click();
  await page.keyboard.press("t");
  await drag(page, [317, 965], [1452, 1012]);
  await page.keyboard.insertText("プレゼンテーションを、もっと自由に。");
  await page.screenshot({ path: "test-results/editing.png" });
  await page.keyboard.press("Escape");
  await page.screenshot({ path: "test-results/text.png" });
  await page.getByRole("button", { name: "スライドを追加" }).click();
  await page.getByRole("button", { name: "スライド 1 (1/2)" }).click();
  await page.mouse.click(...(await on(page, 742, 208)));
  await page.waitForTimeout(400);
  await page.screenshot({ path: "test-results/editor.png" });
  await page.getByRole("button", { name: "設定", exact: true }).click();
  await page.getByRole("button", { name: "ダーク" }).click();
  await page.getByRole("button", { name: "閉じる" }).click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: "test-results/dark.png" });
});
