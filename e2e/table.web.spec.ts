import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { on } from "./canvas";

interface Cell { text: string; rowSpan: number; colSpan: number; fill: string | null; style: Record<string, unknown> }
interface Table { type: string; x: number; y: number; width: number; height: number; columns: number[]; rows: { height: number }[]; cells: Cell[][] }

/** The table as it would be copied: our own format holds everything. */
async function table(page: Page): Promise<Table> {
  const json = await page.evaluate(() => {
    const data = new DataTransfer();
    document.dispatchEvent(new ClipboardEvent("copy", { clipboardData: data, bubbles: true, cancelable: true }));
    return data.getData("application/x-planaslyde+json");
  });
  const { nodes } = JSON.parse(json) as { nodes: Table[] };
  const [node] = nodes;
  if (!node) throw new Error("no table");
  return node;
}
const texts = (t: Table) => t.cells.map((line) => line.map((c) => c.text));

const paste = (page: Page, text: string, html = "") =>
  page.evaluate(([text, html]) => {
    const data = new DataTransfer();
    data.setData("text/plain", text ?? "");
    if (html) data.setData("text/html", html);
    // Spreadsheets also offer a picture of the cells.
    if (html) data.items.add(new File([new Uint8Array([1])], "image.png", { type: "image/png" }));
    (document.activeElement ?? document.body).dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, [text, html]);

async function clickCell(page: Page, t: Table, row: number, column: number, modifiers: "Shift"[] = [], button: "left" | "right" = "left") {
  const x = t.x + t.columns.slice(0, column).reduce((a, b) => a + b, 0) + (t.columns[column] ?? 0) / 2;
  const y = t.y + t.rows.slice(0, row).reduce((a, r) => a + r.height, 0) + (t.rows[row]?.height ?? 0) / 2;
  for (const m of modifiers) await page.keyboard.down(m);
  await page.mouse.click(...(await on(page, x, y)), { button });
  for (const m of modifiers) await page.keyboard.up(m);
}

async function start(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto("/");
  await page.getByRole("button", { name: "白紙" }).click();
  await page.getByRole("button", { name: /\(1\/1\)$/ }).locator("canvas").waitFor();
  return errors;
}
const field = (page: Page) => page.getByRole("textbox", { name: "テキスト", exact: true });
const focusCanvas = (page: Page) => page.getByTestId("canvas").focus();

test("adds a table, fills it with the keyboard, and changes its structure", async ({ page }) => {
  test.slow();
  const errors = await start(page);
  await page.getByRole("button", { name: "表を追加" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "3 行 × 3 列" }).hover();
  await page.screenshot({ path: "test-results/table/insert.png" });
  await page.getByRole("dialog").getByRole("button", { name: "3 行 × 3 列" }).click();
  await focusCanvas(page);
  await page.keyboard.press("Enter");
  await expect(field(page)).toBeFocused();
  const words = ["項目", "今年", "昨年", "売上", "120", "100", "利益", "30", "とても長い文章を入れると行が高くなる"];
  for (const [i, word] of words.entries()) {
    await page.keyboard.type(word);
    if (i < words.length - 1) await page.keyboard.press("Tab");
    await expect(field(page)).toBeFocused();
  }
  await page.waitForTimeout(250);
  await page.screenshot({ path: "test-results/table/typing.png" });
  // Tab after the last cell adds a row.
  await page.keyboard.press("Tab");
  await expect(field(page)).toHaveValue("");
  await page.keyboard.type("合計");
  await page.keyboard.press("Shift+Tab");
  await expect(field(page)).toHaveValue(words[8] ?? "");
  await page.keyboard.press("Escape");
  await expect(field(page)).toHaveCount(0);
  await page.keyboard.press("Escape");
  let t = await table(page);
  expect(texts(t)).toEqual([words.slice(0, 3), words.slice(3, 6), words.slice(6, 9), ["合計", "", ""]]);
  expect(t.rows[2]?.height).toBeGreaterThan((t.rows[1]?.height ?? 0) * 1.5);

  // A click on the selected table goes into a cell, Shift extends the selection from there.
  await clickCell(page, t, 3, 0);
  await expect(field(page)).toHaveValue("合計");
  await clickCell(page, t, 3, 2, ["Shift"]);
  await expect(field(page)).toHaveCount(0);
  const tools = page.getByRole("group", { name: "選択したものの操作" });
  await tools.getByRole("button", { name: "行・列・セル" }).click();
  await page.waitForTimeout(200);
  await page.screenshot({ path: "test-results/table/menu.png" });
  await page.getByRole("menuitem", { name: "セルを結合" }).click();
  await tools.getByRole("button", { name: "セルの色" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "#FFDE45" }).click();
  await focusCanvas(page);
  await page.keyboard.press("Control+b");
  await page.keyboard.press("Escape");
  t = await table(page);
  expect(t.cells[3]?.[0]).toMatchObject({ text: "合計", colSpan: 3, fill: "#FFDE45", style: { fontWeight: 700 } });

  // The menu of the right mouse button works on the cell below it.
  await clickCell(page, t, 1, 1, [], "right");
  await page.getByRole("menuitem", { name: "左に列を追加" }).click();
  await focusCanvas(page);
  await page.keyboard.press("Escape");
  t = await table(page);
  expect(texts(t)[1]).toEqual(["売上", "", "120", "100"]);
  expect(t.cells[3]?.[0]?.colSpan).toBe(4);
  for (let i = 0; i < 3; i++) {
    await clickCell(page, t, 0, 0, [], "right");
    await page.getByRole("menuitem", { name: "右に列を追加" }).click();
    await focusCanvas(page);
    await page.keyboard.press("Escape");
    t = await table(page);
  }
  expect(t.x + t.width, "stays on the slide").toBeLessThanOrEqual(1920.01);
  for (let i = 0; i < 3; i++) await page.keyboard.press("Control+z");
  await page.waitForTimeout(250);
  await page.screenshot({ path: "test-results/table/merged.png" });
  await page.keyboard.press("Control+z");
  expect((await table(page)).columns).toHaveLength(3);

  // The line between two columns can be dragged.
  t = await table(page);
  const line = await on(page, t.x + (t.columns[0] ?? 0), t.y + 20);
  await page.mouse.move(...line);
  await page.mouse.down();
  await page.mouse.move(line[0] - 40, line[1], { steps: 4 });
  await page.mouse.up();
  const dragged = await table(page);
  expect(dragged.columns[0]).toBeLessThan((t.columns[0] ?? 0) - 30);
  expect(dragged.width).toBeCloseTo(t.width, 3);
  expect(errors).toEqual([]);
});

test("pastes from a spreadsheet, as a table or into cells", async ({ page }) => {
  const errors = await start(page);
  await focusCanvas(page);
  await paste(page, '商品\t数\r\n"りんご\n(赤)"\t3\r\n', "<html><body><table><tr><td>x</td></tr></table></body></html>");
  let t = await table(page);
  expect(t.type).toBe("table");
  expect(texts(t)).toEqual([["商品", "数"], ["りんご\n(赤)", "3"]]);

  // Into the selected cell. The table grows.
  await clickCell(page, t, 1, 1);
  await expect(field(page)).toBeFocused();
  await paste(page, "5\t6\n7\t8");
  await expect(field(page)).toHaveCount(0);
  await focusCanvas(page);
  const copied = await page.evaluate(() => {
    const data = new DataTransfer();
    document.dispatchEvent(new ClipboardEvent("copy", { clipboardData: data, bubbles: true, cancelable: true }));
    return data.getData("text/plain");
  });
  expect(copied).toBe("5\t6\n7\t8");
  // The arrow keys move the selected cells, with Shift one end of them.
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Shift+ArrowDown");
  // Delete empties the cells and leaves the table.
  await page.keyboard.press("Delete");
  await page.keyboard.press("Escape");
  t = await table(page);
  expect(texts(t)).toEqual([["", "", ""], ["", "", "6"], ["", "", "8"]]);

  await page.keyboard.press("Delete");
  await page.getByRole("tab", { name: "レイヤー" }).click();
  await expect(page.getByRole("tabpanel", { name: "レイヤー" }).getByRole("listitem")).toHaveCount(0);

  // Ordinary text stays text.
  await focusCanvas(page);
  await paste(page, "ただの文章\n二行目");
  await expect(page.getByRole("tabpanel", { name: "レイヤー" }).getByText("ただの文章")).toBeVisible();
  expect(errors).toEqual([]);
});

test("sets the look of a table and shows it in the presentation", async ({ page }) => {
  const errors = await start(page);
  await focusCanvas(page);
  await paste(page, Array.from({ length: 6 }, (_, r) => ["名前", "部署", "担当", "進み具合"].map((s) => (r === 0 ? s : `${s} ${r}`)).join("\t")).join("\n"));
  await page.getByRole("button", { name: "書式", exact: true }).click();
  const panel = page.getByRole("complementary", { name: "書式" });
  await panel.getByRole("button", { name: "しま模様" }).click();
  await panel.getByRole("button", { name: "最初の列" }).click();
  await panel.getByRole("region", { name: "罫線" }).getByRole("textbox", { name: "太さ" }).fill("4");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Control+0");
  // Turned tables keep their cells where they are drawn.
  await panel.getByRole("textbox", { name: "回転" }).fill("8");
  await page.keyboard.press("Enter");
  await focusCanvas(page);
  await page.keyboard.press("Enter");
  await expect(field(page)).toBeFocused();
  await page.keyboard.press("Tab");
  await page.waitForTimeout(300);
  await page.screenshot({ path: "test-results/table/style.png" });
  await page.keyboard.press("Escape");
  await page.keyboard.press("F5");
  await page.waitForTimeout(900);
  await page.screenshot({ path: "test-results/table/presenting.png" });
  await page.keyboard.press("Escape");

  await page.keyboard.press("Control+e");
  const pdf = page.waitForEvent("download");
  await page.getByRole("button", { name: "保存先を選ぶ…" }).click();
  await (await pdf).saveAs("test-results/table/export.pdf");
  const content = readFileSync("test-results/table/export.pdf").toString("latin1");
  // 部署, as the font maps it back.
  for (const code of ["90e8", "7f72"]) expect(content).toContain(`><${code}>`);
  expect(errors).toEqual([]);
});
