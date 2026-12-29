import { existsSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { answerDialog, invoke, launch } from "./desktop-app";
import { createPlanaFile } from "./plana-file";

let folder: string;
test.beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), "plana-e2e-"));
});
test.afterAll(() => rmSync(folder, { recursive: true, force: true }));

test("writes a PowerPoint file and opens it again", async () => {
  const file = join(folder, "deck.plana");
  writeFileSync(file, createPlanaFile({ slides: 3, nodesPerSlide: 6 }));
  const app = await launch(file, 9361);
  try {
    const { page } = app;
    const pptx = join(folder, "資料.pptx");
    // Only files from the dialog can be read.
    expect(await invoke(page, "read_presentation", { path: pptx })).toContain("access-denied");
    await page.keyboard.press("Control+e");
    await page.getByRole("button", { name: "PowerPoint", exact: true }).click();
    await page.screenshot({ path: "test-results/pptx-export.png" });
    await page.getByRole("button", { name: "保存先を選ぶ…" }).click();
    await answerDialog(app.process.pid, pptx, "1001");
    await expect(page.getByRole("status").filter({ hasText: "書き出しました" })).toContainText(pptx, { timeout: 20_000 });
    await page.getByRole("button", { name: "閉じる" }).click();
    const { size } = statSync(pptx);
    expect(size).toBeGreaterThan(5000);

    await page.keyboard.press("Control+o");
    await answerDialog(app.process.pid, pptx, "1148");
    await expect(page.getByRole("textbox", { name: "プロジェクト名" })).toHaveValue("資料", { timeout: 20_000 });
    await expect(page.getByText("PowerPoint ファイルを読み込みました")).toHaveCount(0);
    await page.waitForTimeout(500);
    await page.screenshot({ path: "test-results/pptx-import.png" });
    // The result is a project of its own.
    expect(existsSync(pptx) && statSync(pptx).size).toBe(size);
    expect(app.errors).toEqual([]);
  } finally {
    await app.close();
  }
});

// Real files, which cannot be part of the repository: PPTX_SAMPLES=<folder> pnpm test:desktop pptx
test("opens every sample", async () => {
  const samples = process.env.PPTX_SAMPLES ?? "";
  test.skip(samples === "", "no samples");
  test.setTimeout(600_000);
  const file = join(folder, "start.plana");
  writeFileSync(file, createPlanaFile({ slides: 1, nodesPerSlide: 1 }));
  const app = await launch(file, 9362);
  try {
    const { page } = app;
    await expect(page.getByRole("textbox", { name: "プロジェクト名" })).toBeVisible();
    await page.getByRole("button", { name: /\(1\/1\)$/ }).locator("canvas").waitFor();
    let previous = false;
    for (const name of readdirSync(samples).filter((n) => n.endsWith(".pptx"))) {
      await page.keyboard.press("Control+o");
      await answerDialog(app.process.pid, join(samples, name), "1148");
      // The one before is not stored.
      if (previous) await page.getByRole("button", { name: "保存しない" }).click();
      previous = true;
      await expect(page.getByRole("textbox", { name: "プロジェクト名" })).toHaveValue(name.replace(".pptx", ""), { timeout: 20_000 });
      await page.waitForTimeout(700);
      await page.screenshot({ path: `test-results/samples/${name}.png` });
    }
    expect(app.errors).toEqual([]);
  } finally {
    await app.close();
  }
});
