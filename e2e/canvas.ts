import type { ConsoleMessage, Page } from "@playwright/test";

/** Screen position of a point on the slide, wherever the canvas is and however large it is shown. */
export async function on(page: Page, x: number, y: number): Promise<[number, number]> {
  const box = await page.getByTestId("canvas").boundingBox();
  const view = await page.evaluate(() => (window as unknown as { __planaRenderer: { view: { x: number; y: number; zoom: number } } }).__planaRenderer.view);
  return [x * view.zoom + view.x + (box?.x ?? 0), y * view.zoom + view.y + (box?.y ?? 0)];
}

/** Errors and warnings, except that reading pixels is slow, which drivers mention on computers without a GPU. */
export const isProblem = (m: ConsoleMessage) => m.type() === "error" || (m.type() === "warning" && !m.text().includes("GPU stall due to ReadPixels"));
