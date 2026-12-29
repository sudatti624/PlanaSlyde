import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { on } from "./canvas";

interface Chart { type: string; kind: string; categories: string[]; series: { name: string; values: (number | null)[] }[]; colors: string[]; legend: string; labels: boolean; max: number | null }
async function chart(page: Page): Promise<Chart> {
  await page.getByTestId("canvas").focus();
  const json = await page.evaluate(() => {
    const data = new DataTransfer();
    document.dispatchEvent(new ClipboardEvent("copy", { clipboardData: data, bubbles: true, cancelable: true }));
    return data.getData("application/x-planaslyde+json");
  });
  const [node] = (JSON.parse(json) as { nodes: Chart[] }).nodes;
  if (!node) throw new Error("no chart");
  return node;
}

const paste = (page: Page, text: string) =>
  page.evaluate((text) => {
    const data = new DataTransfer();
    data.setData("text/plain", text);
    (document.activeElement ?? document.body).dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, text);

let errors: string[];
test.beforeEach(async ({ page }) => {
  errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto("/");
  await page.getByRole("button", { name: "白紙" }).click();
  await page.getByRole("button", { name: /\(1\/1\)$/ }).locator("canvas").waitFor();
});
test.afterEach(() => expect(errors).toEqual([]));

async function add(page: Page, kind: string) {
  await page.getByRole("button", { name: "グラフを追加" }).click();
  await page.getByRole("menuitem", { name: kind, exact: true }).click();
}
const data = (page: Page) => page.getByRole("region", { name: "データ", exact: true });

test("enters numbers with the keyboard and pastes a table", async ({ page }) => {
  await add(page, "縦棒");
  const first = data(page).getByRole("textbox", { name: "項目 1, 系列 1" });
  await expect(first).toBeFocused();
  await page.keyboard.type("1,200");
  await page.keyboard.press("Enter");
  await expect(data(page).getByRole("textbox", { name: "項目 2, 系列 1" })).toBeFocused();
  await page.keyboard.type("abc");
  await expect(data(page).getByRole("textbox", { name: "項目 2, 系列 1" })).toHaveAttribute("aria-invalid", "true");
  await page.waitForTimeout(250);
  await page.screenshot({ path: "test-results/chart/data.png" });
  let c = await chart(page);
  expect(c.series[0]?.values).toEqual([1200, null, 50, 80]);

  await data(page).getByRole("button", { name: "項目", exact: true }).click();
  await expect(data(page).getByRole("textbox", { name: "項目 5", exact: true })).toBeFocused();
  await data(page).getByRole("button", { name: "系列", exact: true }).click();
  await expect(data(page).getByRole("textbox", { name: "系列 3", exact: true })).toBeFocused();
  c = await chart(page);
  expect([c.categories.length, c.series.length]).toEqual([5, 3]);
  await data(page).getByRole("button", { name: "「系列 1」を削除" }).click();
  expect((await chart(page)).colors[0]).toBe("#EB6834");

  await data(page).locator('[data-cell="0:1"]').focus();
  await paste(page, "月\t売上\t利益\r\n1月\t¥1,000\t△200\r\n2月\t¥1,500\t300\r\n3月\t¥1,300\t450\r\n");
  c = await chart(page);
  expect(c).toMatchObject({ categories: ["1月", "2月", "3月"], series: [{ name: "売上", values: [1000, 1500, 1300] }, { name: "利益", values: [-200, 300, 450] }] });
  await page.waitForTimeout(300);
  await page.screenshot({ path: "test-results/chart/pasted.png" });
  await page.keyboard.press("Control+z");
  expect((await chart(page)).categories).toHaveLength(5);

  // Escape in the table closes it, a double click on the chart brings it back.
  await data(page).locator('[data-cell="0:1"]').focus();
  await page.keyboard.press("Escape");
  await expect(data(page)).toHaveCount(0);
  await page.mouse.dblclick(...(await on(page, 960, 620)));
  await expect(data(page)).toBeVisible();
});

test("shows every kind, in the presentation and in the PDF as well", async ({ page }) => {
  test.slow();
  await add(page, "円");
  await page.getByRole("button", { name: "書式", exact: true }).click();
  const panel = page.getByRole("complementary", { name: "書式" });
  const kinds = panel.getByRole("group", { name: "グラフの種類" });
  await data(page).getByRole("textbox", { name: "系列 1", exact: true }).focus();
  await paste(page, "\t東京\t大阪\t名古屋\n春\t120\t80\t45\n夏\t150\t95\t60\n秋\t90\t110\t75\n冬\t170\t85\t50\n年末\t210\t120\t-30");
  await data(page).getByRole("button", { name: "閉じる" }).click();
  for (const kind of ["円", "ドーナツ", "縦棒", "横棒", "折れ線", "面"]) {
    await kinds.getByRole("button", { name: kind, exact: true }).click();
    if (kind === "折れ線") await panel.getByRole("button", { name: "数値を表示" }).click();
    if (kind === "縦棒") {
      await panel.getByRole("button", { name: "数値を表示" }).click();
      await page.waitForTimeout(250);
      await page.screenshot({ path: "test-results/chart/縦棒.png" });
      await panel.getByRole("button", { name: "積み上げ" }).click();
    }
    await page.waitForTimeout(250);
    await page.screenshot({ path: `test-results/chart/${kind}${kind === "縦棒" ? "-積み上げ" : ""}.png` });
    if (kind === "横棒") await panel.getByRole("button", { name: "数値を表示" }).click();
  }
  await panel.getByText("詳細設定").first().click();
  await panel.getByRole("textbox", { name: "目盛りの最大" }).fill("500");
  await page.keyboard.press("Enter");
  expect(await chart(page)).toMatchObject({ kind: "area", max: 500 });

  // The letters follow the tools for texts.
  await page.keyboard.press("Control+b");
  await page.keyboard.press("F5");
  await page.waitForTimeout(900);
  await page.screenshot({ path: "test-results/chart/presenting.png" });
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+e");
  const pdf = page.waitForEvent("download");
  await page.getByRole("button", { name: "保存先を選ぶ…" }).click();
  await (await pdf).saveAs("test-results/chart/export.pdf");
  // 阪, as the font maps it back.
  expect(readFileSync("test-results/chart/export.pdf").toString("latin1")).toContain("><962a>");
});
