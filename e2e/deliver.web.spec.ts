import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { on } from "./canvas";

const bar = (page: Page) => page.getByRole("group", { name: "選択したものの操作" });
let errors: string[];
test.beforeEach(async ({ page }) => {
  errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.getByRole("button", { name: "パステル" }).click();
  await page.getByRole("button", { name: /\(1\/1\)$/ }).locator("canvas").waitFor();
});
test.afterEach(() => expect(errors).toEqual([]));

test("groups objects, moves them as one and reaches inside", async ({ page }) => {
  await page.getByRole("tab", { name: "レイヤー" }).click();
  await page.getByRole("button", { name: "書式", exact: true }).click();
  const x = page.getByRole("textbox", { name: "X", exact: true });
  const layers = page.getByRole("tabpanel", { name: "レイヤー" });
  await page.mouse.click(...(await on(page, 459, 622)));
  await page.keyboard.down("Shift");
  await page.mouse.click(...(await on(page, 234, 764)));
  await page.keyboard.up("Shift");
  await bar(page).getByRole("button", { name: "配置" }).click();
  await page.getByRole("menuitem", { name: "グループ化" }).click();
  await expect(layers.getByRole("button", { name: "グループ(2)" })).toHaveAttribute("aria-pressed", "true");
  await page.screenshot({ path: "test-results/group.png" });

  // One member is enough to take hold of both.
  await page.mouse.click(...(await on(page, 317, 1012)));
  await page.mouse.move(...(await on(page, 459, 622)));
  await page.mouse.down();
  await page.mouse.move(...(await on(page, 553, 551)), { steps: 4 });
  await page.mouse.up();
  await expect(layers.getByRole("button", { name: "グループ(2)" })).toHaveAttribute("aria-pressed", "true");
  await expect(x).toHaveCount(0);
  await layers.getByRole("button", { name: "本文" }).click();
  const moved = Number(await x.inputValue());
  expect(moved).toBeGreaterThan(250);

  // Text inside of a group is edited with a double click. Escape leaves step by step.
  await page.mouse.click(...(await on(page, 317, 1012)));
  await page.mouse.dblclick(...(await on(page, 553, 551)));
  await page.keyboard.press("End");
  await page.keyboard.type("!");
  await page.keyboard.press("Escape");
  await expect(layers.getByRole("button", { name: "タイトル!" })).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(layers.getByRole("button", { name: "グループ(2)" })).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Control+Shift+g");
  await expect(layers.getByRole("button", { name: "グループ(2)" })).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect(layers.getByRole("button", { name: "グループ(2)" })).toBeVisible();
  await layers.getByRole("button", { name: "折りたたむ" }).click();
  await expect(layers.getByRole("button", { name: "本文" })).toHaveCount(0);
});

test("exports a PDF with searchable text, and pictures", async ({ page }) => {
  await page.getByRole("button", { name: "スライドを追加", exact: true }).click();
  await page.keyboard.press("Control+e");
  await page.screenshot({ path: "test-results/export.png" });
  const pdf = page.waitForEvent("download");
  await page.getByRole("button", { name: "保存先を選ぶ…" }).click();
  const file = await pdf;
  expect(file.suggestedFilename()).toBe("無題のプレゼンテーション.pdf");
  await file.saveAs("test-results/export.pdf");
  const content = readFileSync("test-results/export.pdf").toString("latin1");
  expect(content.startsWith("%PDF-1.7")).toBe(true);
  expect(content).toContain("/Count 2/");
  // Nothing on these slides needs a picture.
  expect(content).not.toContain("/Subtype/Image");
  // タイトル, as the font maps it back.
  for (const code of ["30bf", "30a4", "30c8", "30eb"]) expect(content).toContain(`><${code}>`);
  await expect(page.getByRole("status").filter({ hasText: "書き出しました" })).toBeVisible();
  await page.getByRole("button", { name: "閉じる" }).click();

  await page.keyboard.press("Control+e");
  await page.getByRole("button", { name: "PNG", exact: true }).click();
  await page.getByRole("button", { name: "このスライド", exact: true }).click();
  await page.getByRole("button", { name: /3840/ }).click();
  const png = page.waitForEvent("download");
  await page.getByRole("button", { name: "保存先を選ぶ…" }).click();
  await (await png).saveAs("test-results/export-slide.png");
  const picture = readFileSync("test-results/export-slide.png");
  expect([picture.readUInt32BE(16), picture.readUInt32BE(20)]).toEqual([3840, 2160]);
});

test("shows notes, the next slide and the time in the presenter window", async ({ page, context }) => {
  await page.getByRole("button", { name: "発表者ノート: パネルを表示" }).click();
  await page.getByRole("textbox", { name: "発表者ノート" }).fill("最初のメモ\n2 行目");
  await page.screenshot({ path: "test-results/notes.png" });
  await page.getByRole("button", { name: "スライドを追加", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "発表者ノート" })).toHaveValue("");
  await page.getByRole("textbox", { name: "発表者ノート" }).fill("次のメモ");

  await page.getByRole("button", { name: "発表の設定" }).click();
  await page.getByRole("menuitemcheckbox", { name: "発表者ツールを使う" }).click();
  const popup = context.waitForEvent("page");
  await page.getByRole("menuitem", { name: "最初から発表" }).click();
  const view = await popup;
  view.on("pageerror", (e) => errors.push(e.message));
  const stage = page.getByRole("dialog", { name: "発表中の画面" });
  await expect(view.getByTestId("notes")).toHaveText("最初のメモ\n2 行目");
  await expect(view.getByRole("img")).toHaveCount(2);
  await expect(view.getByRole("timer")).toHaveText(/^00:0\d$/);
  await view.screenshot({ path: "test-results/presenter.png" });
  await view.getByRole("button", { name: "次のスライド" }).click();
  await expect(view.getByTestId("notes")).toHaveText("次のメモ");
  await expect(view.getByText("2 / 2")).toBeVisible();
  await view.keyboard.press("ArrowLeft");
  await expect(view.getByText("1 / 2")).toBeVisible();

  // Without the window, the presentation goes on and can bring it back.
  await view.close();
  await expect(stage).toBeVisible();
  await page.mouse.move(700, 500);
  await page.mouse.move(720, 520);
  const again = context.waitForEvent("page");
  await page.getByRole("button", { name: "発表者ツールを開く" }).click();
  const second = await again;
  await expect(second.getByTestId("notes")).toHaveText("最初のメモ\n2 行目");
  // The window can be gone before the key is released. What counts is checked below.
  await second.keyboard.press("Escape").catch((e: unknown) => { if (!second.isClosed()) throw e; });
  await expect(stage).toHaveCount(0);
  await expect.poll(() => second.isClosed()).toBe(true);
});

test("puts dots or squares behind a slide", async ({ page }) => {
  await page.getByRole("button", { name: "書式", exact: true }).click();
  await page.screenshot({ path: "test-results/pattern-none.png" });
  for (const [name, file] of [["ドットグリッド", "dots"], ["方眼", "grid"]] as const) {
    await page.getByRole("button", { name, exact: true }).click();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `test-results/pattern-${file}.png` });
  }
  await page.getByRole("textbox", { name: "間隔" }).fill("80");
  await page.keyboard.press("Enter");
  // A new slide continues the look.
  await page.getByRole("button", { name: "スライドを追加", exact: true }).click();
  await expect(page.getByRole("button", { name: "方眼", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("textbox", { name: "間隔" })).toHaveValue("80");
  await page.getByRole("button", { name: "無地", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "間隔" })).toHaveCount(0);
});

test("exports a PowerPoint file and says what is missing in it", async ({ page }) => {
  await page.keyboard.press("Control+e");
  await page.getByRole("button", { name: "PowerPoint", exact: true }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "保存先を選ぶ…" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("無題のプレゼンテーション.pptx");
  await file.saveAs("test-results/export.pptx");
  const content = readFileSync("test-results/export.pptx");
  expect(content.subarray(0, 2).toString()).toBe("PK");
  expect(content.toString("utf8")).toContain("<a:t>タイトル</a:t>");
  await expect(page.getByRole("status").filter({ hasText: "書き出しました" })).toBeVisible();
});
