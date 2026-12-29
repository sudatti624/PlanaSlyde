import { mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { answerDialog, launch } from "./desktop-app";
import { addFile } from "./media";
import { createPlanaFile } from "./plana-file";

let folder: string;
test.beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), "plana-e2e-"));
});
test.afterAll(() => rmSync(folder, { recursive: true, force: true }));

test("writes a video with stored media", async () => {
  test.setTimeout(120_000);
  const file = join(folder, "deck.plana");
  writeFileSync(file, createPlanaFile({ slides: 3, nodesPerSlide: 6 }));
  const app = await launch(file, 9363);
  try {
    const { page } = app;
    await addFile(page, "colors.mp4", "tone.mp3");
    await expect(page.getByRole("button", { name: "元に戻す" })).toBeEnabled();
    await page.waitForTimeout(1500);
    await page.keyboard.press("Control+e");
    await page.getByRole("button", { name: "動画", exact: true }).click();
    await page.getByRole("button", { name: "保存先を選ぶ…" }).click();
    const target = join(folder, "動画.mp4");
    await answerDialog(app.process.pid, target, "1001");
    const begin = Date.now();
    const done = page.getByRole("status").filter({ hasText: "書き出しました" });
    await expect(done).toContainText(target, { timeout: 90_000 });
    // Nothing had to be left out.
    await expect(page.getByRole("dialog").getByRole("listitem")).toHaveCount(0);
    console.log(JSON.stringify({ video: "1080p30", exportMs: Date.now() - begin, sizeMB: statSync(target).size / 1e6 }));

    expect(app.errors).toEqual([]);
  } finally {
    await app.close();
  }
});
