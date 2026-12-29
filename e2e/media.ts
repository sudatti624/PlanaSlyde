import type { Page } from "@playwright/test";

/**
 * Notes the colors of a point while presenting, from every frame that is drawn. Taking pictures
 * from outside is too slow for that on computers without a GPU. Call it before the start.
 */
export const recordColors = (page: Page, x: number, y: number) => page.evaluate(([px, py]) => {
  type Drawing = { draw(...args: unknown[]): void };
  const seen: string[] = [];
  const context = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true });
  let player: Drawing | undefined;
  Object.defineProperty(window, "__planaPlayer", {
    configurable: true,
    get: () => player,
    set: (next: Drawing) => {
      player = next;
      const draw = next.draw.bind(next);
      next.draw = (...args) => {
        draw(...args);
        const canvas = document.querySelector<HTMLCanvasElement>("[role=dialog] canvas");
        if (!canvas || !context) return;
        const ratio = canvas.width / canvas.clientWidth;
        context.drawImage(canvas, px * ratio, py * ratio, 1, 1, 0, 0, 1, 1);
        const [r = 0, g = 0, b = 0] = context.getImageData(0, 0, 1, 1).data;
        const color = Math.min(r, g, b) > 200 ? "white" : r > 150 && g < 90 && b < 90 ? "red" : g > 150 && r < 90 && b < 90 ? "green" : b > 150 && r < 90 && g < 90 ? "blue" : "other";
        if (seen.at(-1) !== color) seen.push(color);
      };
    },
  });
  Object.assign(window, { __planaColors: seen });
}, [x, y] as const);

export const recordedColors = (page: Page) => page.evaluate(() => (window as unknown as { __planaColors: string[] }).__planaColors.join(" "));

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

/** Notes every state of video and audio. On slow computers a short one can be over before anybody looks. Call it before the start. */
export const recordStates = (page: Page) => page.evaluate(() => {
  const seen: string[] = [];
  new MutationObserver((changes) => {
    // Whole elements arrive as well, when a presentation begins.
    const state = document.querySelector("[data-media]")?.getAttribute("data-media");
    for (const { oldValue } of changes) if (oldValue !== null && seen.at(-1) !== oldValue) seen.push(oldValue);
    if (state && seen.at(-1) !== state) seen.push(state);
  }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-media"], attributeOldValue: true });
  Object.assign(window, { __planaStates: seen });
});

export const recordedStates = (page: Page) => page.evaluate(() => (window as unknown as { __planaStates: string[] }).__planaStates.join(" "));
