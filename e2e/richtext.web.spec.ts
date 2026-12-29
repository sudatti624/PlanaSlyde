import { expect, test, type Page } from "@playwright/test";
import { on } from "./canvas";

let errors: string[];
test.beforeEach(({ page }) => {
  errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
});
test.afterEach(() => expect(errors).toEqual([]));

const field = (page: Page) => page.getByRole("textbox", { name: "テキスト", exact: true });
const bar = (page: Page) => page.getByRole("group", { name: "選択したものの操作" });
const spans = (page: Page) => field(page).locator("span");

async function write(page: Page, text: string) {
  await page.goto("/");
  await page.getByRole("button", { name: "白紙" }).click();
  await page.getByRole("button", { name: /\(1\/1\)$/ }).locator("canvas").waitFor();
  await page.keyboard.press("t");
  await page.mouse.click(420, 300);
  await expect(field(page)).toBeFocused();
  for (const [i, line] of text.split("\n").entries()) {
    if (i > 0) await page.keyboard.press("Enter");
    await page.keyboard.insertText(line);
  }
}

test("changes only the letters that are selected", async ({ page }) => {
  await write(page, "大事なところ");
  await page.keyboard.press("Home");
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Control+b");
  await expect(spans(page)).toHaveText(["大事"]);
  await expect(spans(page)).toHaveCSS("font-weight", "700");
  // The tools show and change the same letters, and the typing goes on.
  await expect(bar(page).getByRole("button", { name: /^太字/ })).toHaveAttribute("aria-pressed", "true");
  await bar(page).getByRole("button", { name: /^下線/ }).click();
  await expect(field(page)).toBeFocused();
  await expect(page.locator("[data-underline]")).toHaveCount(1);
  await bar(page).getByRole("button", { name: "色", exact: true }).click();
  await page.getByRole("button", { name: "#FF5798" }).click();
  await expect(spans(page)).toHaveCSS("color", "rgb(255, 87, 152)");
  await field(page).focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.insertText("!");
  await expect(spans(page)).toHaveText(["大事!"]);
  await page.keyboard.press("End");
  await page.keyboard.insertText("です");
  await expect(field(page)).toHaveText("大事!なところです");
  await expect(spans(page)).toHaveText(["大事!"]);
  await page.screenshot({ path: "test-results/rich-editing.png" });

  // Steps inside of the field.
  await page.keyboard.press("Control+z");
  await expect(field(page)).toHaveText("大事!なところ");
  await page.keyboard.press("Control+y");
  await expect(field(page)).toHaveText("大事!なところです");
  await page.keyboard.press("Escape");
  await expect(field(page)).toHaveCount(0);
  await page.waitForTimeout(300);
  await page.screenshot({ path: "test-results/rich-shown.png" });
  // All of it is one step of the document.
  await page.keyboard.press("Control+z");
  await expect(page.getByRole("button", { name: "やり直す" })).toBeVisible();
  await page.keyboard.press("Control+y");
  await page.mouse.dblclick(500, 320);
  await expect(spans(page)).toHaveText(["大事!"]);
});

test("composes inside of colored letters", async ({ page }) => {
  await write(page, "赤い花");
  await page.keyboard.press("Home");
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Control+b");
  await page.keyboard.press("ArrowRight");
  const cdp = await page.context().newCDPSession(page);
  for (const text of ["き", "きれ", "きれい"]) await cdp.send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length });
  await cdp.send("Input.insertText", { text: "綺麗な" });
  await expect(field(page)).toHaveText("赤い綺麗な花");
  await expect(spans(page)).toHaveText(["赤い綺麗な"]);
  await page.keyboard.insertText("大");
  await expect(field(page)).toHaveText("赤い綺麗な大花");
});

test("moves the lines of a list in and out", async ({ page }) => {
  await write(page, "一番目\n中の一\n中の二\n二番目");
  await expect(field(page).locator("div")).toHaveCount(4);
  await bar(page).getByRole("button", { name: "箇条書き" }).click();
  await page.getByRole("menuitemradio", { name: "番号" }).click();
  await field(page).focus();
  await page.keyboard.press("Control+Home");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Tab");
  const markers = page.locator("[aria-hidden].whitespace-pre");
  await expect(markers).toHaveText(["1.", "a.", "b.", "2."]);
  await page.screenshot({ path: "test-results/rich-list.png" });
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Home");
  await page.keyboard.press("Backspace");
  await expect(markers).toHaveText(["1.", "2.", "a.", "3."]);
  // Backspace joins the lines when there is no level left.
  await page.keyboard.press("Backspace");
  await expect(field(page).locator("div")).toHaveText(["一番目中の一", "中の二", "二番目"]);
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Delete");
  await expect(field(page)).toHaveText("");
  await page.keyboard.insertText("新しい");
  await expect(field(page)).toHaveText("新しい");
});

test("scales the letters together with a group", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "パステル" }).click();
  await page.getByRole("button", { name: /\(1\/1\)$/ }).locator("canvas").waitFor();
  await page.getByRole("tab", { name: "レイヤー" }).click();
  await page.getByRole("button", { name: "書式", exact: true }).click();
  const layer = (name: string) => page.getByRole("tabpanel", { name: "レイヤー" }).getByRole("button", { name, exact: true });
  const number = async (name: string) => Number(await page.getByRole("textbox", { name, exact: true }).inputValue());
  const look = async (name: string) => {
    await layer(name).click();
    return { size: Number(await bar(page).getByRole("textbox", { name: "文字サイズ" }).inputValue()), x: await number("X"), y: await number("Y"), width: await number("幅"), height: await number("高さ") };
  };
  const [title, body] = [await look("タイトル"), await look("本文")];
  await page.keyboard.down("Shift");
  await layer("タイトル").click();
  await page.keyboard.up("Shift");
  await page.keyboard.press("Control+g");
  const left = Math.min(title.x, body.x), top = Math.min(title.y, body.y);
  const right = Math.max(title.x + title.width, body.x + body.width), bottom = Math.max(title.y + title.height, body.y + body.height);
  const drag = async (to: [number, number], from: [number, number]) => {
    await page.mouse.move(...(await on(page, ...from)));
    await page.mouse.down();
    await page.mouse.move(...(await on(page, ...to)), { steps: 6 });
    await page.mouse.up();
  };
  await page.keyboard.down("Shift");
  await drag([left + (right - left) / 2, top + (bottom - top) / 2], [right, bottom]);
  await page.keyboard.up("Shift");
  await page.screenshot({ path: "test-results/rich-group.png" });
  const [small, smallBody] = [await look("タイトル"), await look("本文")];
  expect(small.size / title.size).toBeCloseTo(0.5, 1);
  expect(smallBody.size / body.size).toBeCloseTo(0.5, 1);
  expect(small.height / title.height).toBeCloseTo(0.5, 1);
  await page.keyboard.press("Control+z");
  expect((await look("タイトル")).size).toBe(title.size);
});
