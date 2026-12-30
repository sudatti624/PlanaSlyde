import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { expect, test, type Page } from "@playwright/test";

/** The commands of all pages. Pictures and packed data stay as they are. */
function commands(file: string): string {
  return [...file.matchAll(/\/FlateDecode\/Length (\d+)>>\nstream\n/g)]
    .map((m) => inflateSync(Buffer.from(file.substr(m.index + m[0].length, Number(m[1])), "latin1")).toString("latin1")).join("\n");
}

async function exportPdf(page: Page): Promise<string> {
  await page.keyboard.press("Control+e");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "保存先を選ぶ…" }).click();
  // Tests run side by side, so each needs a file of its own.
  const file = test.info().outputPath("outlines.pdf");
  await (await download).saveAs(file);
  await page.getByRole("button", { name: "閉じる" }).click();
  return readFileSync(file).toString("latin1");
}

async function write(page: Page, text: string): Promise<void> {
  await page.keyboard.press("t");
  await page.mouse.click(500, 300);
  await page.keyboard.insertText(text);
  await page.keyboard.press("Escape");
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "白紙" }).click();
  await page.getByRole("button", { name: /\(1\/1\)$/ }).locator("canvas").waitFor();
});

test("stores letters as outlines, and emoji as pictures", async ({ page }) => {
  await write(page, "拡大 zoom");
  const plain = await exportPdf(page);
  expect(plain).not.toContain("/Subtype/Image");
  // Eight letters, and a space without an outline.
  const drawn = commands(plain);
  expect(drawn.match(/ cm \n[^]*?\nf Q/g)).toHaveLength(6);
  expect(drawn).toContain("3 Tr");

  await page.keyboard.press("Delete");
  await write(page, "絵 😀");
  expect((await exportPdf(page)).match(/\/Subtype\/Image/g)).toHaveLength(2);
});

test("draws gradients in the direction that was chosen", async ({ page }) => {
  const corners = await page.evaluate(async () => {
    const load = (path: string): Promise<unknown> => import(/* @vite-ignore */ path);
    // After a change, the development server gives files a new address. Another copy would know nothing of the canvas.
    const used = /"([^"]*\/thumbnails\.ts[^"]*)"/.exec(await (await fetch("/src/editor/export.ts")).text())?.[1] ?? "/src/editor/thumbnails.ts";
    const { createDocument, createShape } = await load("/src/engine/factory.ts") as typeof import("../src/engine/factory");
    const { renderThumbnail } = await load(used) as typeof import("../src/editor/thumbnails");
    const doc = createDocument("", "", { width: 400, height: 400 });
    const [slide] = Object.values(doc.slides);
    if (!slide) return [];
    const out: number[][] = [];
    for (const angle of [45, 135, 225, 315]) {
      const fill = { type: "linear" as const, angle, opacity: 1, stops: [{ offset: 0, color: "#000000" }, { offset: 1, color: "#FFFFFF" }] };
      const box = { ...createShape("", "rectangle", { x: 0, y: 0, width: 400, height: 400 }), fill, stroke: null };
      const context = (await renderThumbnail({ ...slide, nodes: [box] }, doc, 400))?.getContext("2d");
      // Clockwise from the upper left.
      out.push([[20, 20], [380, 20], [380, 380], [20, 380]].map(([x = 0, y = 0]) => Math.round((context?.getImageData(x, y, 1, 1).data[0] ?? 0) / 128)));
    }
    return out;
  });
  expect(corners).toEqual([[0, 1, 2, 1], [1, 0, 1, 2], [2, 1, 0, 1], [1, 2, 1, 0]]);
});
