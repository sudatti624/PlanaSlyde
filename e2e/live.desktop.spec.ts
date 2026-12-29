/** Shows and controls the presentation of the release build from outside, with Edge in the place of OBS. */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, expect, test, type Page } from "@playwright/test";
import { launch } from "./desktop-app";
import { colorAt } from "./media";
import { findOverflow } from "./overflow";
import { createPlanaFile } from "./plana-file";

const PORT = 6298;
const BASE = `http://127.0.0.1:${PORT}`;
const store = join(process.env.APPDATA ?? "", "org.planaslyde.app", "live.json");

let folder: string;
let previous: Buffer | null;
test.beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), "plana-live-"));
  previous = existsSync(store) ? readFileSync(store) : null;
  writeFileSync(store, JSON.stringify({ enabled: false, port: PORT, viewHash: null, controlHash: null }));
});
test.afterAll(() => {
  if (previous) writeFileSync(store, previous);
  else rmSync(store, { force: true });
  rmSync(folder, { recursive: true, force: true });
});

const dialog = (page: Page) => page.getByRole("dialog");
const openSettings = async (page: Page) => {
  await page.getByRole("button", { name: "設定", exact: true }).click();
  await page.getByRole("button", { name: "OBS・外部からの操作: 設定を開く" }).click();
};
const closeSettings = async (page: Page) => {
  await page.getByRole("button", { name: "閉じる" }).click();
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
};
/** Red, green, blue and alpha of a point, as OBS would mix it. */
async function pixel(page: Page, x: number, y: number): Promise<number[]> {
  const shot = await page.screenshot({ omitBackground: true, clip: { x, y, width: 1, height: 1 } });
  return page.evaluate(async (data) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const context = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d");
    context?.drawImage(await createImageBitmap(new Blob([bytes])), 0, 0);
    return [...(context?.getImageData(0, 0, 1, 1).data ?? [])];
  }, shot.toString("base64"));
}

test("shows the presentation in other programs and takes their commands", async () => {
  const file = join(folder, "live.plana");
  writeFileSync(file, createPlanaFile({ slides: 3, nodesPerSlide: 4 }));
  const app = await launch(file, 9371);
  const { page } = app;
  const browser = await chromium.launch({ channel: "msedge" });
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const problems: string[] = [];
  context.on("console", (m) => m.type() === "error" && problems.push(m.text()));
  context.on("weberror", (e) => problems.push(e.error().message));
  try {
    await page.locator('input[type="file"]').setInputFiles(["e2e/media/colors.mp4"]);
    await page.getByRole("tab", { name: "レイヤー" }).click();
    await expect(page.getByRole("tabpanel", { name: "レイヤー" }).getByRole("listitem")).toHaveCount(5);
    await expect(fetch(BASE)).rejects.toThrow(); // Off by default.

    await openSettings(page);
    await page.getByRole("switch", { name: "連携を有効にする" }).click();
    await expect(page.getByText("動作中")).toBeVisible();
    const create = async (section: string, name: string) => {
      await page.getByRole("region", { name: section }).getByRole("button", { name }).click();
      const text = await dialog(page).locator("pre").first().innerText();
      expect(await findOverflow(page)).toEqual([]);
      return text;
    };
    const viewUrl = await create("OBS に映す", "URL を作る");
    expect(viewUrl).toMatch(new RegExp(`^${BASE}/\\?live#plana_[0-9a-f]{64}$`));
    await page.screenshot({ path: "test-results/live-view-url.png" });
    await page.getByRole("button", { name: "設定できたので閉じる" }).click();
    const nextUrl = await create("外部から操作する", "URL を作る");
    await page.screenshot({ path: "test-results/live-control-url.png" });
    await page.getByRole("button", { name: "設定できたので閉じる" }).click();
    await page.getByRole("switch", { name: "発表を全画面にしない" }).click();
    expect(await findOverflow(page)).toEqual([]);
    await page.screenshot({ path: "test-results/live-settings.png" });
    const key = nextUrl.split("key=")[1] ?? "";
    for (const secret of [key, viewUrl.split("#")[1] ?? ""]) expect(readFileSync(store, "utf8")).not.toContain(secret);
    await closeSettings(page);

    const send = async (command: string) => expect((await fetch(`${BASE}/api/${command}${command.includes("?") ? "&" : "?"}key=${key}`)).status, command).toBe(200);
    const status = async () => (await (await fetch(`${BASE}/api/status`, { headers: { Authorization: `Bearer ${key}` } })).json()) as Record<string, unknown>;
    const stage = page.getByRole("dialog", { name: "発表" });
    expect((await fetch(`${BASE}/api/start`)).status).toBe(401);
    expect(await status()).toEqual({ type: "status", presenting: false });

    // The viewer is there first, then the presentation starts.
    const view = await context.newPage();
    await view.goto(viewUrl);
    const root = view.locator("html");
    expect(await pixel(view, 960, 540)).toEqual([0, 0, 0, 0]);
    await send("start");
    await expect(stage).toHaveAttribute("data-slide", "slide-0");
    expect(await page.evaluate(() => window.innerWidth)).toBeLessThan(await page.evaluate(() => window.screen.width));
    await expect(root).toHaveAttribute("data-slide", "slide-0");
    await expect(root).toHaveAttribute("data-media", "playing");
    for (const color of ["green", "blue"]) await expect.poll(() => colorAt(view, 960, 540), { intervals: [50] }).toBe(color);
    expect(await pixel(view, 20, 1060)).toEqual([255, 255, 255, 255]);
    await view.screenshot({ path: "test-results/live-view.png" });
    await send("media");
    await expect(root).toHaveAttribute("data-media", "paused");

    // The camera flies in both windows.
    await send("next");
    await expect(root).toHaveAttribute("data-moving", "true");
    await expect(stage).toHaveAttribute("data-slide", "slide-1");
    await expect(root).toHaveAttribute("data-slide", "slide-1");
    await expect(root).toHaveAttribute("data-moving", "false");
    expect(await status()).toMatchObject({ presenting: true, slide: { number: 2, name: "Slide 2" }, slides: 3, ended: false, canGoBack: true, choices: [{ number: 1, name: "Slide 3" }] });
    await send("goTo?number=3");
    await expect(root).toHaveAttribute("data-slide", "slide-2");
    await send("back");
    await expect(root).toHaveAttribute("data-slide", "slide-1");

    // Somebody who comes later sees the same. The end is empty.
    const late = await context.newPage();
    await late.goto(viewUrl);
    await expect(late.locator("html")).toHaveAttribute("data-slide", "slide-1");
    await expect(late.locator("html")).toHaveAttribute("data-moving", "false");
    await late.close();
    await send("goTo?number=3");
    await send("next");
    await expect(view.locator("canvas")).toBeHidden();
    await send("end");
    await expect(stage).toHaveCount(0);
    await expect(view.locator("canvas")).toHaveCount(0);

    // Without backgrounds, only the objects are left.
    await openSettings(page);
    await page.getByRole("switch", { name: "背景を透明にする" }).click();
    await closeSettings(page);
    const socket = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
    const received: { type: string; presenting?: boolean }[] = [];
    socket.onmessage = (e: MessageEvent<string>) => received.push(JSON.parse(e.data) as { type: string });
    await new Promise((open) => (socket.onopen = open));
    socket.send(JSON.stringify({ type: "hello", key }));
    await expect.poll(() => received.length).toBe(1);
    socket.send(JSON.stringify({ type: "dance" }));
    socket.send(JSON.stringify({ type: "start" }));
    await expect(root).toHaveAttribute("data-slide", "slide-0");
    await expect.poll(() => received.some((m) => m.type === "error") && received.at(-1)?.presenting).toBe(true);
    expect(await pixel(view, 20, 1060)).toEqual([0, 0, 0, 0]);
    expect((await pixel(view, 511, 327))[3]).toBeGreaterThan(200);
    await view.screenshot({ path: "test-results/live-transparent.png", omitBackground: true });
    await send("end");

    // A new key shuts the old one out at once.
    await openSettings(page);
    await expect(page.getByRole("region", { name: "OBS に映す" })).toContainText("接続中: 1");
    const closed = new Promise<number>((done) => (socket.onclose = (e) => done(e.code)));
    await create("外部から操作する", "URL を作り直す");
    expect(await closed).toBe(4401);
    expect((await fetch(nextUrl)).status).toBe(401);
    await page.getByRole("button", { name: "設定できたので閉じる" }).click();
    await page.getByRole("switch", { name: "連携を有効にする" }).click();
    await expect(page.getByText("停止中")).toBeVisible();
    await expect(fetch(BASE)).rejects.toThrow();
    expect(problems.filter((p) => !p.includes("WebSocket"))).toEqual([]);
    expect(app.errors).toEqual([]);
  } finally {
    await browser.close();
    await app.close();
  }
});
