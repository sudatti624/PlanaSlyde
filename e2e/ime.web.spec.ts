import { expect, test, type CDPSession, type Page } from "@playwright/test";

let errors: string[];
test.beforeEach(({ page }) => {
  errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
});
test.afterEach(() => expect(errors).toEqual([]));

const field = (page: Page) => page.getByRole("textbox", { name: "テキスト", exact: true });
const lines = (page: Page) => field(page).locator("> div");

/** What an input method shows before anything is decided. An empty text cancels it. */
const compose = async (cdp: CDPSession, ...steps: string[]) => {
  for (const text of steps) await cdp.send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length });
};
const decide = (cdp: CDPSession, text: string) => cdp.send("Input.insertText", { text });

/** How many letters are before the caret. */
const caret = (page: Page) => field(page).evaluate((root) => {
  const s = document.getSelection();
  if (!s || s.rangeCount === 0 || !root.contains(s.focusNode)) return -1;
  const range = document.createRange();
  range.setStart(root, 0);
  range.setEnd(s.focusNode as Node, s.focusOffset);
  return range.toString().length;
});

async function start(page: Page, text = ""): Promise<CDPSession> {
  await page.goto("/");
  await page.getByRole("button", { name: "白紙" }).click();
  await page.getByRole("button", { name: /\(1\/1\)$/ }).locator("canvas").waitFor();
  await page.mouse.dblclick(420, 300);
  await expect(field(page)).toBeFocused();
  // The editor selects everything one frame after it has opened.
  await page.waitForTimeout(100);
  if (text) await page.keyboard.insertText(text);
  return page.context().newCDPSession(page);
}
const left = async (page: Page, times: number) => {
  for (let i = 0; i < times; i++) await page.keyboard.press("ArrowLeft");
};

test("converts one part of a sentence after the other", async ({ page }) => {
  const cdp = await start(page);
  const parts = [["きょう", "今日"], ["は", "は"], ["あたらしい", "新しい"], ["きかくを", "企画を"], ["せつめいします", "説明します"], ["。", "。"]] as const;
  let written = "";
  for (const [read, meant] of parts) {
    await compose(cdp, ...Array.from(read, (_, i) => read.slice(0, i + 1)), meant);
    await expect(field(page)).toHaveText(written + meant);
    await decide(cdp, meant);
    written += meant;
    await expect(field(page)).toHaveText(written);
    expect(await caret(page)).toBe(written.length);
  }
});

test("converts in the middle of a text and cancels", async ({ page }) => {
  const cdp = await start(page, "春の花が咲く");
  await left(page, 4);
  await compose(cdp, "あ", "あか", "あかい", "赤い");
  await expect(field(page)).toHaveText("春の赤い花が咲く");
  // Backspace makes it shorter, Escape takes it back.
  await compose(cdp, "あか", "あ", "");
  await expect(field(page)).toHaveText("春の花が咲く");
  expect(await caret(page)).toBe(2);
  await compose(cdp, "し", "しろ", "白い");
  await decide(cdp, "白い");
  await expect(field(page)).toHaveText("春の白い花が咲く");
  expect(await caret(page)).toBe(4);
  await page.keyboard.press("Backspace");
  await page.keyboard.insertText("く");
  await expect(field(page)).toHaveText("春の白く花が咲く");
});

test("replaces what is selected", async ({ page }) => {
  const cdp = await start(page, "古い題名です");
  await page.keyboard.press("Home");
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Shift+ArrowRight");
  await compose(cdp, "あ", "あたらしい");
  await decide(cdp, "新しい");
  await expect(field(page)).toHaveText("新しい題名です");
  expect(await caret(page)).toBe(3);
});

test("converts before, inside and behind bold letters", async ({ page }) => {
  const cdp = await start(page, "前太字後");
  await left(page, 1);
  await page.keyboard.press("Shift+ArrowLeft");
  await page.keyboard.press("Shift+ArrowLeft");
  await page.keyboard.press("Control+b");
  const bold = field(page).locator("span");
  await expect(bold).toHaveText(["太字"]);
  await page.keyboard.press("Home");
  await compose(cdp, "さ", "さい");
  await decide(cdp, "最");
  await expect(field(page)).toHaveText("最前太字後");
  await expect(bold).toHaveText(["太字"]);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await compose(cdp, "い", "いん");
  await decide(cdp, "い");
  await expect(field(page)).toHaveText("最前太い字後");
  await expect(bold).toHaveText(["太い字"]);
  await page.keyboard.press("End");
  await compose(cdp, "の", "のち");
  await decide(cdp, "日");
  await expect(field(page)).toHaveText("最前太い字後日");
  await expect(bold).toHaveText(["太い字"]);
});

test("keeps the letters in their lines while a long text is converted", async ({ page }) => {
  const cdp = await start(page);
  const long = "とても長い文章を変換しながら入力しても途中で文字が消えたり二重に入ったりしない";
  await compose(cdp, ...Array.from(long, (_, i) => long.slice(0, i + 1)));
  await expect(field(page)).toHaveText(long);
  await decide(cdp, long);
  await expect(field(page)).toHaveText(long);
  expect(await caret(page)).toBe(long.length);
  await page.keyboard.press("Control+z");
  await expect(field(page)).toHaveText("");
  await page.keyboard.press("Control+y");
  await expect(field(page)).toHaveText(long);
});

test("takes back a conversion as a whole, however long it took", async ({ page }) => {
  const cdp = await start(page, "花");
  // Longer than the pause that separates steps of typing.
  await page.waitForTimeout(1000);
  for (const text of ["あ", "あか", "赤い"]) {
    await compose(cdp, text);
    await page.waitForTimeout(1000);
  }
  await decide(cdp, "赤い");
  await expect(field(page)).toHaveText("花赤い");
  await page.waitForTimeout(1000);
  await page.keyboard.insertText("実");
  await expect(field(page)).toHaveText("花赤い実");
  for (const text of ["花赤い", "花", ""]) {
    await page.keyboard.press("Control+z");
    await expect(field(page)).toHaveText(text);
  }
  await page.keyboard.press("Control+y");
  await page.keyboard.press("Control+y");
  await expect(field(page)).toHaveText("花赤い");
});

test("converts in a list with Enter and Tab", async ({ page }) => {
  const cdp = await start(page, "一");
  const bar = page.getByRole("group", { name: "選択したものの操作" });
  await bar.getByRole("button", { name: "箇条書き" }).click();
  await page.getByRole("menuitemradio", { name: "番号" }).click();
  await field(page).focus();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await compose(cdp, "に", "二");
  await decide(cdp, "二");
  await expect(lines(page)).toHaveText(["一", "二"]);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await compose(cdp, "さ", "さん", "三");
  await decide(cdp, "三");
  await expect(lines(page)).toHaveText(["一", "二", "三"]);
  await expect(page.locator("[aria-hidden].whitespace-pre")).toHaveText(["1.", "a.", "b."]);
  await page.keyboard.press("Shift+Tab");
  await expect(page.locator("[aria-hidden].whitespace-pre")).toHaveText(["1.", "a.", "2."]);
  await compose(cdp, "ば", "番");
  await decide(cdp, "番");
  await expect(lines(page)).toHaveText(["一", "二", "三番"]);
});
