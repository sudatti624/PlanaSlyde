import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { addFile } from "./media";

/** Every picture is drawn and encoded without a GPU on CI machines: over a minute and a half for five seconds of film even on a fast computer. */
const PATIENCE = process.env.CI ? 420_000 : 90_000;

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

async function add(page: Page, ...names: string[]) {
  await addFile(page, ...names);
  await page.getByRole("tab", { name: "レイヤー" }).click();
  await expect(page.getByRole("tabpanel", { name: "レイヤー" }).getByRole("listitem")).toHaveCount(names.length);
  await page.getByRole("tab", { name: "スライド", exact: true }).click();
}

async function start(page: Page, format: string, size: RegExp) {
  await page.keyboard.press("Control+e");
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "動画", exact: true }).click();
  await dialog.getByRole("button", { name: format, exact: true }).click();
  await dialog.getByRole("button", { name: size }).click();
  await dialog.getByRole("textbox", { name: "待ち時間" }).fill("0.5");
  await dialog.getByRole("textbox", { name: "待ち時間" }).press("Enter");
  return dialog;
}

async function save(page: Page, name: string): Promise<string> {
  const download = page.waitForEvent("download", { timeout: PATIENCE });
  await page.getByRole("button", { name: "保存先を選ぶ…" }).click();
  await (await download).saveAs(`test-results/${name}`);
  await expect(page.getByRole("status").filter({ hasText: "書き出しました" })).toBeVisible();
  return readFileSync(`test-results/${name}`).toString("base64");
}

/** Colors in the middle at some moments, and how loud the sound is there. */
const look = (page: Page, data: string, mime: string, moments: number[]) => page.evaluate(async ([base64, type, times]) => {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const video = document.createElement("video");
  const wait = (event: string) => new Promise((done, failed) => {
    video.addEventListener(event, done, { once: true });
    video.addEventListener("error", () => failed(new Error(video.error?.message)), { once: true });
  });
  const loaded = wait("loadeddata");
  video.src = URL.createObjectURL(new Blob([bytes], { type }));
  await loaded;
  const context = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true });
  const colors: string[] = [];
  for (const t of times) {
    const seeked = wait("seeked");
    video.currentTime = t;
    await seeked;
    context?.clearRect(0, 0, 1, 1);
    context?.drawImage(video, video.videoWidth / 2, video.videoHeight / 2, 1, 1, 0, 0, 1, 1);
    const [r = 0, g = 0, b = 0, a = 0] = context?.getImageData(0, 0, 1, 1).data ?? [];
    colors.push(a < 20 ? "clear" : Math.min(r, g, b) > 200 ? "white" : r > 150 && g < 90 && b < 90 ? "red" : g > 150 && r < 90 && b < 90 ? "green" : b > 150 && r < 90 && g < 90 ? "blue" : `${r},${g},${b},${a}`);
  }
  const sound = await new OfflineAudioContext(1, 1, 48_000).decodeAudioData(bytes.buffer).catch(() => null);
  const samples = sound?.getChannelData(0);
  const loud = times.map((t) => (samples ? Math.max(...samples.subarray(Math.round(t * 48_000), Math.round((t + 0.05) * 48_000))) > 0.01 : false));
  return { duration: video.duration, width: video.videoWidth, height: video.videoHeight, colors, loud };
}, [data, mime, moments] as const);

test("exports a WebM video with the video and the next slide", async ({ page }) => {
  test.setTimeout(PATIENCE + 30_000);
  await add(page, "colors.mp4");
  await page.getByRole("button", { name: "スライドを追加" }).click();
  const dialog = await start(page, "WebM", /1280/);
  // The video, the pause, the transition and a pause.
  await expect(dialog.getByText(/^長さ 0:0[4-5]$/)).toBeVisible();
  await page.screenshot({ path: "test-results/video-export.png" });
  const film = await look(page, await save(page, "film.webm"), "video/webm", [0.5, 1.5, 2.5, 3.3]);
  expect(film).toMatchObject({ width: 1280, height: 720, colors: ["red", "green", "blue", "blue"] });
  expect(film.duration).toBeGreaterThan(5.2);
  expect(film.duration).toBeLessThan(5.6);
});

test("exports MP4 with the sound of a file", async ({ page }) => {
  test.setTimeout(PATIENCE + 30_000);
  test.skip(!(await page.evaluate(async () => (await VideoEncoder.isConfigSupported({ codec: "avc1.640028", width: 1280, height: 720 })).supported)), "no encoder for H.264");
  await add(page, "colors.webm", "tone.mp3");
  await start(page, "MP4", /1280/);
  const film = await look(page, await save(page, "film.mp4"), "video/mp4", [0.5, 1.5, 2.5]);
  expect(film).toMatchObject({ width: 1280, height: 720 });
  expect(film.loud[0]).toBe(true);
});

test("exports WebM without the background", async ({ page }) => {
  test.setTimeout(PATIENCE + 30_000);
  const dialog = await start(page, "WebM", /1280/);
  await dialog.getByRole("switch", { name: /背景を透過/ }).click();
  expect((await look(page, await save(page, "clear.webm"), "video/webm", [0.2])).colors).toEqual(["clear"]);
});

test("exports a GIF, and stops when told", async ({ page }) => {
  test.setTimeout(PATIENCE + 30_000);
  await add(page, "colors.mp4");
  await start(page, "GIF", /480/);
  const data = await save(page, "film.gif");
  const gif = await page.evaluate(async (base64) => {
    const decoder = new ImageDecoder({ data: Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)), type: "image/gif" });
    await decoder.tracks.ready;
    await decoder.completed;
    const frames = decoder.tracks.selectedTrack?.frameCount ?? 0;
    const context = Object.assign(document.createElement("canvas"), { width: 480, height: 270 }).getContext("2d");
    const colors: number[][] = [];
    for (const frameIndex of [5, 15, 25]) {
      const { image } = await decoder.decode({ frameIndex });
      context?.drawImage(image, 0, 0);
      image.close();
      colors.push([...(context?.getImageData(240, 135, 1, 1).data ?? [])].slice(0, 3).map((v) => Math.round(v / 255)));
    }
    return { frames, colors };
  }, data);
  expect(gif).toEqual({ frames: 35, colors: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] });
  await page.getByRole("button", { name: "閉じる" }).click();

  const dialog = await start(page, "WebM", /3840/);
  await page.getByRole("button", { name: "保存先を選ぶ…" }).click();
  await dialog.getByRole("button", { name: "キャンセル" }).click();
  await expect(page.getByRole("button", { name: "保存先を選ぶ…" })).toBeVisible();
  // The browser complains about pictures that nobody closed only when it collects them.
  await (await page.context().newCDPSession(page)).send("HeapProfiler.collectGarbage");
  await page.waitForTimeout(500);
});
