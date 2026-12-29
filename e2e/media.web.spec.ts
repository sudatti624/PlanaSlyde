import { expect, test, type Page } from "@playwright/test";
import { on } from "./canvas";
import { addFile, colorAt } from "./media";

let errors: string[];
test.beforeEach(async ({ page }) => {
  errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto("/");
  await page.getByRole("button", { name: "白紙" }).click();
  await page.getByRole("button", { name: /\(1\/1\)$/ }).locator("canvas").waitFor();
  await page.getByRole("tab", { name: "レイヤー" }).click();
});
test.afterEach(() => expect(errors).toEqual([]));

const layers = (page: Page) => page.getByRole("tabpanel", { name: "レイヤー" }).getByRole("listitem");
const stage = (page: Page) => page.getByRole("dialog", { name: "発表" });
const format = (page: Page) => page.getByRole("button", { name: "書式", exact: true }).click();
const center = [720, 450] as const;
const drawn = (page: Page) => page.evaluate(() => (window as unknown as { __planaPlayer: { frames: number } }).__planaPlayer.frames);

for (const file of ["colors.mp4", "colors.webm"])
  test(`plays a video by itself: ${file}`, async ({ page }) => {
    await addFile(page, file);
    await expect(layers(page)).toHaveText([file]);
    // The poster, next to the mark in the middle.
    await expect.poll(async () => colorAt(page, ...(await on(page, 850, 480)))).toBe("red");
    await page.screenshot({ path: `test-results/media-${file}.png` });
    await page.keyboard.press("F5");
    await expect(stage(page)).toHaveAttribute("data-media", "playing");
    await expect.poll(() => colorAt(page, ...center), { intervals: [50] }).toBe("green");
    await expect.poll(() => colorAt(page, ...center), { intervals: [50] }).toBe("blue");
    // Stays on its last picture, and draws nothing more.
    await expect(stage(page)).toHaveAttribute("data-media", "paused");
    await page.waitForTimeout(300);
    const before = await drawn(page);
    expect(await colorAt(page, ...center)).toBe("blue");
    await page.waitForTimeout(500);
    expect((await drawn(page)) - before).toBeLessThan(3);
  });

test("starts, pauses and ends a video on click", async ({ page }) => {
  await addFile(page, "colors.mp4");
  await expect(layers(page)).toHaveCount(1);
  await format(page);
  const panel = page.getByRole("complementary", { name: "書式" });
  await panel.getByRole("button", { name: "クリック" }).click();
  await panel.getByRole("region", { name: "動画" }).getByRole("button", { name: "詳細設定" }).click();
  await panel.getByRole("textbox", { name: "開始" }).fill("1.2");
  await panel.getByRole("textbox", { name: "開始" }).press("Enter");
  await panel.getByRole("textbox", { name: "終了" }).fill("1.8");
  await panel.getByRole("textbox", { name: "終了" }).press("Enter");
  await expect(panel.getByRole("textbox", { name: "終了" })).toHaveValue("1.8");
  await page.waitForTimeout(300);
  await page.screenshot({ path: "test-results/media-panel.png" });
  await page.keyboard.press("Escape");
  await page.keyboard.press("F5");
  await expect(stage(page)).toHaveAttribute("data-media", "paused");
  await expect.poll(() => colorAt(page, ...center)).toBe("red");
  await page.mouse.move(690, 440);
  await page.mouse.move(...center);
  await expect(stage(page)).toHaveCSS("cursor", "pointer");
  await page.mouse.click(...center);
  await expect(stage(page)).toHaveAttribute("data-media", "playing");
  await expect.poll(() => colorAt(page, ...center), { intervals: [50] }).toBe("green");
  // The part ends before the blue one.
  await expect(stage(page)).toHaveAttribute("data-media", "paused");
  await page.waitForTimeout(300);
  expect(await colorAt(page, ...center)).toBe("green");
  // Again from its start, with the key.
  await page.keyboard.press("k");
  await page.waitForFunction(() => document.querySelector("[data-media=playing]"));
  await page.keyboard.press("k");
  await expect(stage(page)).toHaveAttribute("data-media", "paused");
  await page.screenshot({ path: "test-results/media-present.png" });
  // Next to the video, a click goes on as always.
  await page.mouse.click(20, 450);
  await expect(page.getByText("発表は終わりです")).toBeVisible();
  await expect(stage(page)).toHaveAttribute("data-media", "none");
});

test("repeats a video and changes its cover", async ({ page }) => {
  await addFile(page, "colors.webm");
  await expect(layers(page)).toHaveCount(1);
  await format(page);
  const panel = page.getByRole("complementary", { name: "書式" });
  const video = panel.locator("video");
  await video.evaluate((v: HTMLVideoElement) => new Promise((done) => {
    v.addEventListener("seeked", done, { once: true });
    v.currentTime = 2.5;
  }));
  await panel.getByRole("button", { name: "この場面を表紙にする" }).click();
  await expect.poll(async () => colorAt(page, ...(await on(page, 850, 480)))).toBe("blue");
  await panel.getByRole("button", { name: "くり返す" }).click();
  await page.keyboard.press("F5");
  await expect.poll(() => colorAt(page, ...center), { intervals: [50] }).toBe("red");
  await expect.poll(() => colorAt(page, ...center), { intervals: [50] }).toBe("blue");
  await expect.poll(() => colorAt(page, ...center), { intervals: [50] }).toBe("red");
  await expect(stage(page)).toHaveAttribute("data-media", "playing");
});

test("moves GIF pictures only while presenting", async ({ page }) => {
  await addFile(page, "colors.gif");
  await expect(layers(page)).toHaveText(["colors.gif"]);
  await expect.poll(async () => colorAt(page, ...(await on(page, 960, 540)))).toBe("red");
  await page.waitForTimeout(500);
  expect(await colorAt(page, ...(await on(page, 960, 540)))).toBe("red");
  await page.keyboard.press("F5");
  for (const color of ["blue", "red", "blue"]) await expect.poll(() => colorAt(page, ...center), { intervals: [30] }).toBe(color);
});

test("keeps music playing across slides and hides its button", async ({ page }) => {
  await addFile(page, "tone.mp3");
  await expect(layers(page)).toHaveText(["tone.mp3"]);
  await expect(page.getByRole("group", { name: "選択したものの操作" }).getByRole("button", { name: "色", exact: true })).toBeVisible();
  await format(page);
  const panel = page.getByRole("complementary", { name: "書式" });
  await panel.getByRole("button", { name: "くり返す" }).click();
  await panel.getByRole("button", { name: "次のスライドでも続ける" }).click();
  await page.screenshot({ path: "test-results/media-audio.png" });
  await panel.getByRole("button", { name: "発表ではボタンを隠す" }).click();
  await page.getByRole("button", { name: "スライドを追加" }).click();
  await page.keyboard.press("F5");
  await expect(stage(page)).toHaveAttribute("data-media", "playing");
  await expect.poll(() => colorAt(page, ...center)).toBe("white");
  await page.keyboard.press("ArrowRight");
  await expect(stage(page)).toHaveAttribute("data-moving", "false");
  await expect(stage(page)).toHaveAttribute("data-media", "playing");
  await page.keyboard.press("ArrowRight");
  await expect(stage(page)).toHaveAttribute("data-media", "none");
});

test("waits until the object has appeared, and stops with the slide", async ({ page }) => {
  await addFile(page, "colors.mp4");
  await expect(layers(page)).toHaveCount(1);
  await page.getByRole("button", { name: "動き", exact: true }).click();
  await page.getByRole("group", { name: "動きの種類" }).getByRole("button", { name: "フェード", exact: true }).click();
  await page.getByRole("button", { name: "スライドを追加" }).click();
  await page.keyboard.press("F5");
  await expect(stage(page)).toHaveAttribute("data-media", "paused");
  await page.waitForTimeout(300);
  await page.keyboard.press("ArrowRight");
  await expect(stage(page)).toHaveAttribute("data-media", "playing");
  await expect(stage(page)).toHaveAttribute("data-animating", "false");
  await page.keyboard.press("ArrowRight");
  await expect(stage(page)).toHaveAttribute("data-moving", "false");
  await expect(stage(page)).toHaveAttribute("data-media", "none");
  await page.keyboard.press("ArrowLeft");
  await expect(stage(page)).toHaveAttribute("data-media", "playing");
});

test("copies, undoes and refuses media", async ({ page }) => {
  await addFile(page, "colors.mp4", "tone.mp3");
  await expect(layers(page)).toHaveCount(2);
  await page.getByTestId("canvas").focus();
  await page.keyboard.press("Control+c");
  await page.keyboard.press("Control+v");
  await expect(layers(page)).toHaveCount(4);
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await expect(layers(page)).toHaveCount(0);
  await page.keyboard.press("Control+Shift+z");
  await expect(layers(page)).toHaveCount(2);
  // The start of an MP4 file and nothing after it.
  await page.locator('input[type="file"]').setInputFiles({ name: "broken.mp4", mimeType: "video/mp4", buffer: Buffer.from("\0\0\0\x18ftypmp42\0\0\0\0mp42isom") });
  await expect(page.getByRole("alert")).toContainText("broken.mp4 は、このパソコンでは再生できない方式");
  await expect(layers(page)).toHaveCount(2);
});
