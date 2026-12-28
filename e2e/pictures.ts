import type { Page } from "@playwright/test";

/** Adds a picture with the button for images, and leaves it selected. */
export async function addPicture(page: Page, name = "写真.png"): Promise<void> {
  const png = await page.evaluate(() => {
    const c = Object.assign(document.createElement("canvas"), { width: 600, height: 400 });
    const g = c.getContext("2d");
    if (!g) throw new Error("no context");
    const paint = g.createLinearGradient(0, 0, 600, 400);
    paint.addColorStop(0, "#FF5798");
    paint.addColorStop(1, "#FFDE45");
    g.fillStyle = paint;
    g.fillRect(0, 0, 600, 400);
    return c.toDataURL("image/png").split(",")[1] ?? "";
  });
  await page.locator('input[type="file"]').setInputFiles({ name, mimeType: "image/png", buffer: Buffer.from(png, "base64") });
}
