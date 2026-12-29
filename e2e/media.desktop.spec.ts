/** Video and audio in the release build, where they are stored outside of the web view. Run `pnpm app:build` first. */
import { appendFileSync, copyFileSync, ftruncateSync, mkdtempSync, openSync, closeSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { answerDialog, invoke, launch } from "./desktop-app";
import { colorAt } from "./media";
import { memory } from "./memory";
import { createPlanaFile } from "./plana-file";

let folder: string;
test.beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), "plana-media-"));
});
test.afterAll(() => rmSync(folder, { recursive: true, force: true }));

const add = (page: Page, ...files: string[]) => page.locator('input[type="file"]').setInputFiles(files);
/** The test library refuses to pass on more than 50 MB. */
async function addLarge(page: Page, file: string): Promise<void> {
  const session = await page.context().newCDPSession(page);
  const { root } = await session.send("DOM.getDocument");
  const { nodeId } = await session.send("DOM.querySelector", { nodeId: root.nodeId, selector: 'input[type="file"]' });
  await session.send("DOM.setFileInputFiles", { nodeId, files: [file] });
  await session.detach();
}
const layers = (page: Page) => page.getByRole("tabpanel", { name: "レイヤー" }).getByRole("listitem");
const stage = (page: Page) => page.getByRole("dialog", { name: "発表" });

/** Presents the first slide, sees the video move and leaves again. */
async function play(page: Page): Promise<void> {
  await page.getByTestId("canvas").focus();
  await page.keyboard.press("F5");
  await expect(stage(page)).toHaveAttribute("data-media", "playing");
  const size = await page.evaluate(() => [window.innerWidth / 2, window.innerHeight / 2] as const);
  for (const color of ["green", "blue"]) await expect.poll(() => colorAt(page, ...size), { intervals: [50] }).toBe(color);
  await page.keyboard.press("Escape");
  await expect(stage(page)).toHaveCount(0);
}

test("stores, plays and recovers video and audio", async () => {
  const file = join(folder, "動画.plana");
  writeFileSync(file, createPlanaFile({ slides: 1, nodesPerSlide: 0 }));
  let app = await launch(file, 9361);
  try {
    const { page } = app;
    await page.getByRole("tab", { name: "レイヤー" }).click();
    await add(page, "e2e/media/tone.mp3", "e2e/media/colors.mp4");
    await expect(layers(page)).toHaveCount(2);
    await play(page);
    await page.keyboard.press("Control+s");
    await expect(page.getByRole("status")).toHaveText("保存済み");
    // Stored as it is, next to its manifest.
    const saved = readFileSync(file);
    for (const name of ["colors.mp4", "tone.mp3"]) expect(saved.includes(readFileSync(`e2e/media/${name}`)), name).toBe(true);
    expect(await invoke(page, "finish_media", { extension: "mp4" })).toContain("bad-request");
    const read = (path: string) => page.evaluate((p) => fetch(`http://media.localhost/${p}`).then(() => "read", () => "refused"), path);
    expect(await read("..%2Frecent.json")).toBe("refused");
    // The page may ask, but the backend refuses. That leaves exactly one message.
    expect(app.errors.filter((e) => !e.includes("media.localhost"))).toEqual(["Failed to load resource: net::ERR_FAILED"]);
  } finally {
    await app.close();
  }

  app = await launch(file, 9362);
  try {
    const { page } = app;
    await page.getByRole("tab", { name: "レイヤー" }).click();
    await expect(layers(page)).toHaveCount(2);
    await play(page);
    await add(page, "e2e/media/colors.webm");
    await expect(layers(page)).toHaveCount(3);
    // Long enough for the recovery copy.
    await page.waitForTimeout(4500);
    expect(app.errors).toEqual([]);
  } finally {
    await app.crash();
  }

  app = await launch(file, 9363);
  try {
    const { page } = app;
    await page.getByRole("button", { name: "復元する" }).click();
    await expect(page.getByRole("status")).toHaveText("未保存の変更");
    await page.getByRole("tab", { name: "レイヤー" }).click();
    await expect(layers(page)).toHaveCount(3);
    await play(page);
    await page.keyboard.press("Control+s");
    await expect(page.getByRole("status")).toHaveText("保存済み");
    expect(app.errors).toEqual([]);
  } finally {
    await app.close();
  }
});

const LARGE = 300;
/** A short video followed by a part that players skip. */
function largeVideo(name: string): string {
  const video = join(folder, name);
  copyFileSync("e2e/media/colors.mp4", video);
  const box = Buffer.alloc(8);
  box.writeUInt32BE(LARGE << 20);
  box.write("free", 4, "latin1");
  const start = statSync(video).size;
  appendFileSync(video, box);
  const handle = openSync(video, "r+");
  ftruncateSync(handle, start + (LARGE << 20));
  closeSync(handle);
  return video;
}

/** Through the page, as dropped files go. */
test("does not load a large video into memory", async () => {
  test.setTimeout(120_000);
  const video = largeVideo("large.mp4");

  const file = join(folder, "large.plana");
  writeFileSync(file, createPlanaFile({ slides: 1, nodesPerSlide: 0 }));
  const app = await launch(file, 9364);
  try {
    const { page } = app;
    // Playing alone needs memory, whatever the size.
    await page.getByRole("tab", { name: "レイヤー" }).click();
    await add(page, "e2e/media/colors.mp4");
    await expect(layers(page)).toHaveCount(1);
    await play(page);
    await page.getByTestId("canvas").focus();
    await page.keyboard.press("Delete");
    await expect(layers(page)).toHaveCount(0);
    const before = memory(app.process.pid);
    await page.getByRole("tab", { name: "レイヤー" }).click();
    let from = performance.now();
    await addLarge(page, video);
    await expect(layers(page)).toHaveCount(1, { timeout: 60_000 });
    const imported = performance.now() - from;
    await play(page);
    from = performance.now();
    await page.keyboard.press("Control+s");
    await expect(page.getByRole("status")).toHaveText("保存済み", { timeout: 60_000 });
    const saved = performance.now() - from;
    await page.waitForTimeout(3000);
    const after = memory(app.process.pid);
    console.log(JSON.stringify({ video: `${LARGE} MB`, importMs: Math.round(imported), saveMs: Math.round(saved), memoryMB: [before, after] }));
    expect(after - before).toBeLessThan(200);
    expect(app.errors).toEqual([]);
  } finally {
    await app.close();
  }
});

test("takes files from the dialog of the system", async () => {
  const video = largeVideo("選んだ動画.mp4");
  const picture = join(folder, "絵.gif");
  copyFileSync("e2e/media/colors.gif", picture);
  const file = join(folder, "picked.plana");
  writeFileSync(file, createPlanaFile({ slides: 1, nodesPerSlide: 0 }));
  const app = await launch(file, 9365);
  try {
    const { page } = app;
    expect(await invoke(page, "read_picked", { index: 0 })).toContain("access-denied");
    await page.getByRole("tab", { name: "レイヤー" }).click();
    const choose = async (path: string) => {
      await page.getByRole("button", { name: "メディア", exact: true }).click();
      await answerDialog(app.process.pid, path, "1148");
    };
    await choose(picture);
    await expect(layers(page)).toHaveText(["絵.gif"]);
    await choose(video);
    const from = performance.now();
    await expect(layers(page)).toHaveCount(2, { timeout: 30_000 });
    console.log(JSON.stringify({ picked: `${LARGE} MB`, importMs: Math.round(performance.now() - from) }));
    await play(page);
    await page.screenshot({ path: "test-results/media-desktop.png" });
    expect(app.errors).toEqual([]);
  } finally {
    await app.close();
  }
});
