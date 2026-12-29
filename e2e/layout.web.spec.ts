import { expect, test } from "@playwright/test";
import { addFile } from "./media";
import { addPicture } from "./pictures";
import { findOverflow } from "./overflow";

const NAMES = {
  ja: { addChart: "グラフを追加", addTable: "表を追加", list: "箇条書き", numbers: "番号", shadow: "影", hard: "くっきり", marker: "文字の背景", box: "枠全体", tools: "選択したものの操作", corners: "角丸", emphasis: "強調", font: "フォント: 標準", title: "タイトル", pastel: "パステル", format: "書式", motion: "動き", layers: "レイヤー", slides: "スライド", settings: "設定", close: "閉じる", arrange: "配置", present: "発表の設定", flow: "フロー", advanced: "詳細設定", fly: "画面外から", timeline: "タイムライン", notes: "発表者ノート: パネルを表示", keys: "キーフレームで編集", add: "スライドを追加", layouts: "レイアウトを選んで追加", about: "PlanaSlyde について", grid: "ドットグリッド" },
  en: { addChart: "Add chart", addTable: "Add table", list: "List", numbers: "Numbers", shadow: "Shadow", hard: "Hard", marker: "Text background", box: "Whole box", tools: "Selection tools", corners: "Corner radius", emphasis: "Emphasis", font: "Font: Default", title: "Title", pastel: "Pastel", format: "Format", motion: "Motion", layers: "Layers", slides: "Slides", settings: "Settings", close: "Close", arrange: "Arrange", present: "Presentation options", flow: "Flow", advanced: "Advanced", fly: "Fly", timeline: "Timeline", notes: "Speaker notes: Show panel", keys: "Edit as keyframes", add: "Add slide", layouts: "Choose a layout to add", about: "About PlanaSlyde", grid: "Dot grid" },
} as const;

for (const language of ["ja", "en"] as const)
  for (const [size, viewport, left, right] of [["small", { width: 960, height: 640 }, 176, 264], ["usual", { width: 1440, height: 900 }, 208, 280]] as const)
    test(`fits all text: ${language}, ${size}`, async ({ page }) => {
      test.slow();
      const n = NAMES[language];
      await page.setViewportSize(viewport);
      await page.addInitScript((state) => localStorage.setItem("planaslyde.settings", JSON.stringify({ state, version: 2 })), { language, leftWidth: left, rightWidth: right });
      const check = async (name: string) => {
        await page.waitForTimeout(250);
        await page.screenshot({ path: `test-results/layout/${language}-${size}-${name}.png` });
        expect.soft(await findOverflow(page), name).toEqual([]);
      };
      const button = (name: string) => page.getByRole("button", { name, exact: true });

      await page.goto("/");
      await check("home");
      await button(n.settings).click();
      await check("settings");
      await button(n.about).click();
      await check("about");
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);

      await button(n.pastel).click();
      await page.getByRole("button", { name: /\(1\/1\)$/ }).locator("canvas").waitFor();
      await check("start");
      await button(n.format).click();
      await button(n.grid).click();
      await page.getByRole("button", { name: n.advanced }).first().click();
      await check("background");
      await page.getByRole("tab", { name: n.layers }).click();
      const layer = page.getByRole("tabpanel", { name: n.layers }).getByRole("listitem");
      await layer.nth(1).getByRole("button").first().click();
      await check("text");
      await button(n.marker).click();
      await check("marker");
      await page.getByRole("dialog").getByRole("button", { name: "#FFDE45" }).click();
      await button(n.shadow).click();
      await check("shadow");
      await page.getByRole("dialog").getByRole("button", { name: n.hard }).click();
      await page.keyboard.press("Escape");
      await button(n.box).scrollIntoViewIfNeeded();
      await check("text-background");
      await page.getByRole("region", { name: n.shadow }).scrollIntoViewIfNeeded();
      await check("text-shadow");
      if (size === "usual") {
        await button(n.list).click();
        await check("list");
        await page.keyboard.press("Escape");
      }
      await page.getByRole("complementary", { name: n.format }).getByRole("button", { name: n.numbers }).click();
      await check("numbers");
      await button(n.font).click();
      await check("fonts");
      await page.keyboard.press("Escape");
      await button(n.arrange).click();
      await check("arrange");
      await page.keyboard.press("Escape");
      await layer.nth(2).getByRole("button").first().click();
      await check("shape");
      await addPicture(page);
      await expect(layer).toHaveCount(4);
      await check("image");
      await page.getByRole("group", { name: n.tools }).getByRole("button", { name: n.corners }).click();
      await check("image-corners");
      await page.keyboard.press("Escape");
      await page.keyboard.press("Delete");
      await expect(layer).toHaveCount(3);
      await page.getByTestId("canvas").focus();
      await page.keyboard.press("Control+a");
      await check("several");

      for (const [file, name] of [["colors.mp4", "video"], ["tone.mp3", "audio"]] as const) {
        await addFile(page, file);
        await expect(layer).toHaveCount(4);
        await check(name);
        await page.getByTestId("canvas").focus();
        await page.keyboard.press("Delete");
        await expect(layer).toHaveCount(3);
      }

      await button(n.addTable).click();
      await check("table-insert");
      await page.getByRole("dialog").getByRole("button").nth(9).click();
      await expect(layer).toHaveCount(4);
      await check("table");
      await page.getByTestId("canvas").focus();
      await page.keyboard.press("Delete");
      await expect(layer).toHaveCount(3);

      await button(n.addChart).click();
      await page.getByRole("menuitem").first().click();
      await expect(layer).toHaveCount(4);
      await check("chart");
      await page.getByTestId("canvas").focus();
      await page.keyboard.press("Delete");
      await expect(layer).toHaveCount(3);

      await button(n.motion).click();
      await layer.nth(1).getByRole("button").first().click();
      await check("motion");
      await button(n.emphasis).click();
      await check("motion-emphasis");
      await page.getByRole("group").filter({ has: page.getByRole("button", { name: n.emphasis, exact: true }) }).last().getByRole("button").first().click();
      await button(n.fly).click();
      await page.waitForTimeout(900);
      await button(n.timeline).click();
      await check("motion-settings");
      await button(n.keys).click();
      await check("keyframes");
      await button(n.notes).click();
      await check("notes");
      await button(n.present).click();
      await check("present");
      await page.keyboard.press("Escape");
      await page.keyboard.press("Control+e");
      await check("export");
      await page.keyboard.press("Escape");

      await button(n.layouts).click();
      await check("layouts");
      await page.keyboard.press("Escape");
      await button(n.add).click();
      await button(n.flow).click();
      await check("flow");
      await page.getByRole("complementary").last().getByRole("listitem").getByRole("button").first().click().catch(() => undefined);
      await check("flow-edge");
    });

for (const language of ["ja", "en"] as const)
  test(`fits the tools for text at every width: ${language}`, async ({ page }) => {
    const n = NAMES[language];
    await page.addInitScript((state) => localStorage.setItem("planaslyde.settings", JSON.stringify({ state, version: 2 })), { language });
    await page.goto("/");
    await page.getByRole("button", { name: n.pastel, exact: true }).click();
    await page.getByRole("button", { name: /\(1\/1\)$/ }).locator("canvas").waitFor();
    await page.getByRole("tab", { name: n.layers }).click();
    await page.getByRole("tabpanel", { name: n.layers }).getByRole("listitem").nth(1).getByRole("button").first().click();
    const bar = page.getByRole("toolbar");
    for (const kind of ["text", "table", "chart"]) for (const width of [960, 1139, 1140, 1269, 1270, 1439, 1440, 1639, 1640]) {
      if (kind === "chart" && width === 960) {
        await page.getByRole("button", { name: n.addChart, exact: true }).click();
        await page.getByRole("menuitem").first().click();
      }
      if (kind === "table" && width === 960) {
        await page.getByRole("button", { name: n.addTable, exact: true }).click();
        await page.getByRole("dialog").getByRole("button").last().click();
      }
      await page.setViewportSize({ width, height: 700 });
      await expect.soft.poll(() => bar.evaluate((e) => e.scrollWidth - e.clientWidth), `${kind}, ${width} px`).toBeLessThanOrEqual(1);
    }
  });
