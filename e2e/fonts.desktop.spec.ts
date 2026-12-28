import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { launch } from "./desktop-app";
import { findOverflow } from "./overflow";
import { createPlanaFile } from "./plana-file";

let folder: string;
test.beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), "plana-e2e-"));
});
test.afterAll(() => rmSync(folder, { recursive: true, force: true }));

test("offers the fonts of this computer and names missing ones", async () => {
  const file = join(folder, "fonts.plana");
  writeFileSync(file, createPlanaFile({ slides: 1, nodesPerSlide: 1, fontFamily: "Not Installed Anywhere" }));
  const app = await launch(file, 9357);
  try {
    const { page } = app;
    await expect(page.getByRole("alert")).toContainText("Not Installed Anywhere");
    await page.getByRole("tab", { name: "レイヤー" }).click();
    await page.getByRole("tabpanel", { name: "レイヤー" }).getByRole("listitem").getByRole("button").first().click();
    const font = page.getByRole("button", { name: /^フォント: / });
    const start = Date.now();
    await font.click();
    const options = page.getByRole("group", { name: "この PC のフォント" }).getByRole("option");
    await expect(options.first()).toBeVisible();
    console.log(JSON.stringify({ fonts: await options.count(), openMs: Date.now() - start }));
    expect(await options.count()).toBeGreaterThan(20);
    await expect(page.getByRole("option", { name: "Not Installed Anywhere" })).toContainText("この PC にありません");
    await page.waitForTimeout(500);
    expect(await findOverflow(page)).toEqual([]);
    await page.screenshot({ path: "test-results/fonts-desktop.png" });

    // Each name finds a font of its own, not the one that stands in.
    const names = (await options.allTextContents()).filter((n) => !/dings|symbol|icons|mdl2|marlett/i.test(n));
    const unknown = await page.evaluate((all) => {
      const ctx = document.createElement("canvas").getContext("2d");
      if (!ctx) return all;
      const width = (font: string) => {
        ctx.font = `40px ${font}`;
        return ctx.measureText("mmmMWil1 あア漢").width;
      };
      return all.filter((n) => width(`"${n}", monospace`) === width("monospace") && width(`"${n}", serif`) === width("serif"));
    }, names);
    console.log(JSON.stringify({ unknown }));
    expect(unknown.length).toBeLessThan(names.length * 0.05);
    await page.getByRole("combobox", { name: "フォントを検索" }).fill("arial");
    await page.keyboard.press("Enter");
    await expect(font).toHaveAccessibleName(/^フォント: Arial/);
    expect(app.errors).toEqual([]);
  } finally {
    await app.close();
  }
});
