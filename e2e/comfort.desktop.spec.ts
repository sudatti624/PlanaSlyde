import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { invoke, launch } from "./desktop-app";
import { createPlanaFile } from "./plana-file";

let folder: string;
test.beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), "plana-versions-"));
});
test.afterAll(() => rmSync(folder, { recursive: true, force: true }));

test("keeps earlier versions of a saved file and opens them", async () => {
  const file = join(folder, "versions.plana");
  writeFileSync(file, createPlanaFile({ slides: 1, nodesPerSlide: 2 }));
  const app = await launch(file, 9371);
  try {
    const { page } = app;
    const layers = page.getByRole("tabpanel", { name: "レイヤー" }).getByRole("listitem");
    const status = page.getByRole("status");
    await page.getByRole("tab", { name: "レイヤー" }).click();
    await expect(layers).toHaveCount(2);
    const openVersions = async () => {
      await page.keyboard.press("Control+k");
      await page.getByRole("combobox").fill("以前の版");
      await page.keyboard.press("Enter");
    };
    const versions = page.getByRole("dialog", { name: "以前の版" });
    await openVersions();
    await expect(versions.getByText("まだありません")).toBeVisible();
    await page.keyboard.press("Escape");

    await layers.first().getByRole("button").first().click();
    await page.getByTestId("canvas").focus();
    await page.keyboard.press("Delete");
    await expect(layers).toHaveCount(1);
    await page.keyboard.press("Control+s");
    await expect(status).toHaveText("保存済み");
    await openVersions();
    await expect(versions.getByRole("listitem")).toHaveCount(1);
    await versions.getByRole("button", { name: "今の状態を残す" }).click();
    await expect(versions.getByRole("listitem")).toHaveCount(2);
    await page.screenshot({ path: "test-results/versions.png" });
    await versions.getByRole("listitem").last().getByRole("button", { name: "開く" }).click();
    await page.getByRole("tab", { name: "レイヤー" }).click();
    await expect(layers).toHaveCount(2);
    // It has no place of its own yet, so the newer file is safe.
    await expect(status).not.toHaveText("保存済み");

    expect(await invoke(page, "open_url", { url: "file:///C:/Windows/notepad.exe" })).toContain("bad-request");
    expect(await invoke(page, "read_version", { path: "C:\\Windows\\win.ini", id: 1 })).toContain("access-denied");
    expect(app.errors).toEqual([]);
  } finally {
    await app.close();
  }
});

test("offers updates, but does not look for them on its own", async () => {
  const file = join(folder, "updates.plana");
  writeFileSync(file, createPlanaFile({ slides: 1, nodesPerSlide: 1 }));
  const app = await launch(file, 9372);
  try {
    const { page } = app;
    await page.getByRole("button", { name: "設定", exact: true }).click();
    await page.getByRole("button", { name: "PlanaSlyde について" }).click();
    const about = page.getByRole("dialog", { name: "PlanaSlyde について" });
    await expect(about.getByRole("button", { name: "更新を確認" })).toBeEnabled();
    await expect(about.getByRole("status")).toHaveText("更新");
    await expect(about.getByRole("switch", { name: "起動時に確認する" })).not.toBeChecked();
    await page.screenshot({ path: "test-results/updates.png" });
    expect(app.errors).toEqual([]);
  } finally {
    await app.close();
  }
});
