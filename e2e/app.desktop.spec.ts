/** Drives the release build through the WebView2 debugging port. Run `pnpm app:build` first. */
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, expect, test, type Page } from "@playwright/test";
import { EXE, invoke, launch } from "./desktop-app";
import { createPlanaFile } from "./plana-file";

/** Private memory of the app and its WebView2 processes in MB. */
function memory(pid: number | undefined): number {
  const script = `$all = Get-CimInstance Win32_Process; $ids = @(${pid}); do { $n = $ids.Count; $ids += @($all | Where-Object { $_.ParentProcessId -in $ids -and $_.ProcessId -notin $ids } | ForEach-Object ProcessId) } while ($ids.Count -gt $n); ($all | Where-Object ProcessId -in $ids | Measure-Object PrivatePageCount -Sum).Sum`;
  return Math.round(Number(execFileSync("powershell", ["-NoProfile", "-Command", script], { encoding: "utf8" })) / 2 ** 20);
}

let folder: string;
test.beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), "plana-e2e-"));
});
test.afterAll(() => rmSync(folder, { recursive: true, force: true }));

test("opens, edits, saves and reopens a file", async () => {
  const file = join(folder, "日本語 プロジェクト.plana");
  writeFileSync(file, createPlanaFile({ slides: 2, nodesPerSlide: 4 }));
  const original = readFileSync(file);
  let app = await launch(file, 9341);
  try {
    const { page } = app;
    await expect(page.getByRole("textbox", { name: "プロジェクト名" })).toHaveValue("外部ファイル");
    await page.getByRole("button", { name: "スライドを追加" }).click();
    await expect(page.getByRole("status")).toHaveText("未保存の変更");
    await page.keyboard.press("Control+s");
    await expect(page.getByRole("status")).toHaveText("保存済み");
    expect(readFileSync(file).equals(original)).toBe(false);
    expect(readdirSync(folder).filter((f) => f.endsWith(".tmp"))).toEqual([]);

    expect(await invoke(page, "read_project", { path: "C:\\Windows\\win.ini" })).toContain("access-denied");
    expect(await invoke(page, "read_project", { path: join(folder, "other.plana") })).toContain("access-denied");
    expect(await invoke(page, "plugin:dialog|open", { options: {} })).toContain("not allowed");
    await page.screenshot({ path: "test-results/desktop.png" });
    console.log(JSON.stringify({ project: "small", startupMs: Math.round(app.startup), memoryMB: memory(app.process.pid) }));
    expect(app.errors).toEqual([]);
  } finally {
    await app.close();
  }
  app = await launch(file, 9342);
  try {
    await expect(app.page.getByRole("button", { name: /\(3\/3\)$/ })).toBeVisible();
    expect(app.errors).toEqual([]);
  } finally {
    await app.close();
  }
});

test("recovers unsaved work after a crash", async () => {
  const file = join(folder, "crash.plana");
  writeFileSync(file, createPlanaFile({ slides: 1, nodesPerSlide: 1 }));
  const original = readFileSync(file);
  let app = await launch(file, 9345);
  await app.page.getByRole("button", { name: "スライドを追加" }).click();
  await app.page.waitForTimeout(4500);
  await app.close(); // Kills the process.
  expect(readFileSync(file).equals(original)).toBe(true);

  app = await launch(file, 9346);
  try {
    const { page } = app;
    await page.getByRole("button", { name: "復元する" }).click();
    await expect(page.getByRole("button", { name: /\(2\/2\)$/ })).toBeVisible();
    await expect(page.getByRole("status")).toHaveText("未保存の変更");
    await page.keyboard.press("Control+s");
    await expect(page.getByRole("status")).toHaveText("保存済み");
    expect(readFileSync(file).equals(original)).toBe(false);
    await page.waitForTimeout(500);
    expect(app.errors).toEqual([]);
  } finally {
    await app.close();
  }
  app = await launch(file, 9347);
  try {
    await app.page.waitForTimeout(800);
    await expect(app.page.getByRole("dialog")).toHaveCount(0);
  } finally {
    await app.close();
  }
});

test("closing without saving leaves nothing to recover", async () => {
  const file = join(folder, "close.plana");
  writeFileSync(file, createPlanaFile({ slides: 1, nodesPerSlide: 1 }));
  let app = await launch(file, 9348);
  const { page, process } = app;
  await page.getByRole("button", { name: "スライドを追加" }).click();
  await page.waitForTimeout(4000);
  const exited = new Promise((done) => process.once("exit", done));
  execFileSync("taskkill", ["/PID", String(process.pid)]); // Asks the window to close.
  await page.getByRole("button", { name: "キャンセル" }).click();
  expect(process.exitCode).toBeNull();
  execFileSync("taskkill", ["/PID", String(process.pid)]);
  await page.getByRole("button", { name: "保存しない" }).click();
  await exited;
  app = await launch(file, 9349);
  try {
    await expect(app.page.getByRole("button", { name: /\(1\/1\)$/ })).toBeVisible();
    await app.page.waitForTimeout(800);
    await expect(app.page.getByRole("dialog")).toHaveCount(0);
  } finally {
    await app.close();
  }
});

test("reports damaged files", async () => {
  const file = join(folder, "damaged.plana");
  const data = createPlanaFile({ slides: 1, nodesPerSlide: 1 });
  data[data.indexOf("Object 0")] = 0x58;
  writeFileSync(file, data);
  const profile = mkdtempSync(join(tmpdir(), "plana-profile-"));
  const process = spawn(EXE, [file], { env: { ...globalThis.process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-port=9343", WEBVIEW2_USER_DATA_FOLDER: profile } });
  try {
    let browser;
    for (let i = 0; !browser && i < 200; i++) browser = await chromium.connectOverCDP("http://127.0.0.1:9343").catch(() => new Promise<undefined>((r) => setTimeout(r, 50)));
    await expect(browser?.contexts()[0]?.pages()[0]?.getByRole("alert") as ReturnType<Page["getByRole"]>).toContainText("壊れている");
  } finally {
    process.kill();
    await new Promise((r) => setTimeout(r, 500));
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});

test("presents in full screen and measures the camera flight", async () => {
  const file = join(folder, "present.plana");
  writeFileSync(file, createPlanaFile({ slides: 20, nodesPerSlide: 60 }));
  const app = await launch(file, 9350);
  try {
    const { page } = app;
    await expect(page.getByRole("button", { name: /\(1\/20\)$/ }).locator("canvas")).toBeVisible();
    const before = await page.evaluate(() => [innerWidth, innerHeight]);
    await page.keyboard.press("F5");
    const stage = page.getByRole("dialog", { name: "発表中の画面" });
    await expect(stage).toHaveAttribute("data-moving", "false");
    await expect.poll(() => page.evaluate(() => innerWidth === screen.width && innerHeight === screen.height)).toBe(true);
    await page.waitForTimeout(500);
    const deltas: number[] = [];
    for (let i = 0; i < 3; i++) {
      deltas.push(...(await page.evaluate(async () => {
        const list: number[] = [];
        const dialog = document.querySelector("[data-moving]") as HTMLElement;
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" }));
        let last = await new Promise<number>((r) => requestAnimationFrame(r));
        for (let started = false; ;) {
          const now = await new Promise<number>((r) => requestAnimationFrame(r));
          list.push(now - last);
          last = now;
          if (dialog.dataset.moving === "true") started = true;
          else if (started || list.length > 1000) return list;
        }
      })));
    }
    const sorted = deltas.sort((a, b) => a - b);
    console.log(JSON.stringify({ camera: "20 slides, 1200 objects", screen: await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]),
      fps: (1000 * sorted.length) / sorted.reduce((a, b) => a + b, 0), p95: sorted[Math.floor(sorted.length * 0.95)], max: sorted.at(-1) }));
    await page.keyboard.press("Escape");
    await expect(stage).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => [innerWidth, innerHeight])).toEqual(before);
    expect(app.errors).toEqual([]);
  } finally {
    await app.close();
  }
});

for (const shadows of [false, true]) test(`measures performance${shadows ? " with shadows" : ""}`, async () => {
  const file = join(folder, `large-${shadows}.plana`);
  writeFileSync(file, createPlanaFile({ slides: 100, nodesPerSlide: 200, shadows }));
  const app = await launch(file, shadows ? 9358 : 9344);
  try {
    const { page } = app;
    const thumbnail = page.getByRole("button", { name: /\(1\/100\)$/ }).locator("canvas");
    await expect(thumbnail).toBeVisible();
    await page.waitForTimeout(1500);
    await page.getByRole("tab", { name: "レイヤー" }).click();
    await page.getByRole("tabpanel", { name: "レイヤー" }).getByRole("button", { name: "Object 199", exact: true }).click();

    // Moves the view back and forth around the middle of the slide for two seconds and records the time between drawn frames.
    const measure = (zoom: boolean) => page.evaluate(async (zoom) => {
      const host = document.querySelector("[data-testid=canvas]") as HTMLElement;
      const renderer = (window as unknown as { __planaRenderer: { frames: number; rendererName: string } }).__planaRenderer;
      const deltas: number[] = [];
      const before = renderer.frames;
      const box = host.getBoundingClientRect();
      const middle = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 };
      const start = performance.now();
      let last = start;
      const end = start + 2000;
      await new Promise<void>((done) => {
        const step = (now: number) => {
          deltas.push(now - last);
          last = now;
          const phase = Math.cos(((now - start) / 1000) * 2 * Math.PI) * 12;
          host.dispatchEvent(new WheelEvent("wheel", { ...middle, deltaY: phase, shiftKey: !zoom, bubbles: true, cancelable: true }));
          if (now < end) requestAnimationFrame(step);
          else done();
        };
        requestAnimationFrame(step);
      });
      const sorted = deltas.slice(1).sort((a, b) => a - b);
      const drawn = renderer.frames - before;
      await new Promise((r) => setTimeout(r, 300));
      const idleStart = renderer.frames;
      await new Promise((r) => setTimeout(r, 1000));
      return {
        renderer: renderer.rendererName, drawn,
        fps: (1000 * sorted.length) / sorted.reduce((a, b) => a + b, 0),
        p95: sorted[Math.floor(sorted.length * 0.95)], max: sorted.at(-1), idleFrames: renderer.frames - idleStart,
      };
    }, zoom);
    const zoomLevel = async () => Number.parseInt((await page.getByText(/^\d+%$/).textContent()) ?? "");
    const zoomBefore = await zoomLevel();
    for (const action of ["pan", "zoom", "zoom again"]) {
      const result = await measure(action !== "pan");
      const memoryMB = memory(app.process.pid);
      console.log(JSON.stringify({ project: "100 slides, 20000 objects", shadows, action, startupMs: Math.round(app.startup), memoryMB, ...result }));
      // Sharp text for everything on the slide once took two gigabytes.
      expect(memoryMB).toBeLessThan(1000);
      expect(result.idleFrames).toBe(0);
    }
    // The slide has to be in view, or the numbers mean nothing.
    expect(await zoomLevel()).toBeGreaterThan(zoomBefore / 2);
    expect(await zoomLevel()).toBeLessThan(zoomBefore * 2);
    if (shadows) await page.screenshot({ path: "test-results/shadows-desktop.png" });
    expect(app.errors).toEqual([]);
  } finally {
    await app.close();
  }
});

test("may read the clipboard for the paste command of the menu", async () => {
  const file = join(folder, "clipboard.plana");
  writeFileSync(file, createPlanaFile({ slides: 1, nodesPerSlide: 1 }));
  const app = await launch(file, 9352);
  try {
    // Only whether it is allowed. The content belongs to whoever runs the test.
    const allowed = await app.page.evaluate(() => {
      window.focus();
      return navigator.clipboard.read().then(() => "yes", (e: unknown) => String(e));
    });
    expect(allowed).toBe("yes");
  } finally {
    await app.close();
  }
});
