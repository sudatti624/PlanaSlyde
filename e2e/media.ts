import type { Page } from "@playwright/test";

/** Color on the screen, reduced to its strongest part. */
export async function colorAt(page: Page, x: number, y: number): Promise<string> {
  const shot = await page.screenshot({ clip: { x: Math.round(x), y: Math.round(y), width: 1, height: 1 } });
  return page.evaluate(async (data) => {
    const picture = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))]));
    const context = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d");
    context?.drawImage(picture, 0, 0);
    const [r = 0, g = 0, b = 0] = context?.getImageData(0, 0, 1, 1).data ?? [];
    if (Math.min(r, g, b) > 200) return "white";
    return r > 150 && g < 90 && b < 90 ? "red" : g > 150 && r < 90 && b < 90 ? "green" : b > 150 && r < 90 && g < 90 ? "blue" : `${r},${g},${b}`;
  }, shot.toString("base64"));
}

export const addFile = (page: Page, ...names: string[]) => page.locator('input[type="file"]').setInputFiles(names.map((n) => `e2e/media/${n}`));
