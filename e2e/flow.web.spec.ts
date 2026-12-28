import { expect, test, type Page } from "@playwright/test";

const errors: string[] = [];
test.beforeEach(({ page }) => {
  errors.length = 0;
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
});
test.afterEach(() => expect(errors).toEqual([]));

const slides = (page: Page) => page.getByRole("tabpanel", { name: "スライド" }).getByRole("listitem");
const stage = (page: Page) => page.getByRole("dialog", { name: "発表中の画面" });

/** Records that something moved. Slow machines can finish a transition before a test looks. */
async function watchMovement(page: Page): Promise<() => Promise<boolean>> {
  await page.evaluate(() => {
    const w = window as unknown as { moved: boolean };
    w.moved = false;
    new MutationObserver((_, observer) => {
      if (!document.querySelector("[data-moving=true]")) return;
      w.moved = true;
      observer.disconnect();
    }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-moving"] });
  });
  return () => page.evaluate(() => (window as unknown as { moved: boolean }).moved);
}

async function openFlow(page: Page, count: number) {
  await page.goto("/");
  await page.getByRole("button", { name: "パステル" }).click();
  await expect(page.getByRole("button", { name: "スライド 1 (1/1)" }).locator("canvas")).toBeVisible();
  for (let i = 1; i < count; i++) await page.getByRole("button", { name: "スライドを追加", exact: true }).click();
  await page.getByRole("button", { name: "フロー", exact: true }).click();
  await expect(page.getByRole("complementary", { name: "つながり" })).toBeVisible();
}

async function drag(page: Page, from: [number, number], to: [number, number]) {
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, { steps: 4 });
  await page.mouse.move(...to, { steps: 4 });
  await page.mouse.up();
}

/** Screen position of a point on a slide of the flow; `u` and `v` are fractions of its size. */
async function at(page: Page, index: number, u: number, v: number): Promise<[number, number]> {
  const box = await page.getByTestId("canvas").boundingBox();
  const p = await page.evaluate(([i, a, b]) => {
    const r = (window as unknown as { __planaRenderer: { flow: { doc: { slideOrder: string[]; slideSize: { width: number; height: number }; flow: { positions: Record<string, { x: number; y: number }> } } }; view: { x: number; y: number; zoom: number } } }).__planaRenderer;
    const { doc } = r.flow;
    const pos = doc.flow.positions[doc.slideOrder[i as number] ?? ""] ?? { x: 0, y: 0 };
    return { x: (pos.x + doc.slideSize.width * (a as number)) * r.view.zoom + r.view.x, y: (pos.y + doc.slideSize.height * (b as number)) * r.view.zoom + r.view.y };
  }, [index, u, v]);
  return [p.x + (box?.x ?? 0), p.y + (box?.y ?? 0)];
}

test("connects slides, adds one by dragging and deletes connections", async ({ page }) => {
  await openFlow(page, 2);
  const port = await at(page, 1, 1, 0.5);
  await drag(page, port, [port[0] - 60, port[1] + 150]);
  await expect(slides(page)).toHaveCount(3);
  await page.keyboard.press("Control+0");

  // A second way out of the first slide.
  await drag(page, await at(page, 0, 1, 0.5), await at(page, 2, 0.5, 0.5));
  const makeDefault = page.getByRole("complementary", { name: "つながり" }).getByRole("button", { name: "既定の経路にする" });
  await expect(makeDefault).toBeVisible();
  await makeDefault.click();
  await expect(page.getByText("「次へ」で進む既定の経路です")).toBeVisible();
  await page.waitForTimeout(400);
  await page.screenshot({ path: "test-results/flow-edge.png" });

  await page.keyboard.press("Delete");
  await page.keyboard.press("Control+z");
  await page.mouse.click(...(await at(page, 0, 0.5, 0.5)));
  await expect(page.getByRole("region", { name: "次のスライド" }).getByRole("listitem")).toHaveCount(2);
});

test("moves slides, undoes it and warns about unreachable slides", async ({ page }) => {
  await openFlow(page, 3);
  const before = await at(page, 1, 0.5, 0.5);
  await drag(page, before, [before[0] + 10, before[1] + 170]);
  const after = await at(page, 1, 0.5, 0.5);
  expect(after[1]).toBeGreaterThan(before[1] + 140);
  await page.keyboard.press("Control+z");
  expect((await at(page, 1, 0.5, 0.5))[1]).toBeCloseTo(before[1]);

  await page.mouse.click(...(await at(page, 0, 0.5, 0.5)));
  await page.getByRole("region", { name: "次のスライド" }).getByRole("listitem").getByRole("button").click();
  await page.getByRole("button", { name: "接続を削除" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByText("「スライド 2」には、開始スライドからたどり着けません")).toBeVisible();
  await page.waitForTimeout(300);
  await page.screenshot({ path: "test-results/flow.png" });
  await page.getByRole("button", { name: "自動で整列" }).click();
  await page.keyboard.press("f");
  await expect(page.getByRole("button", { name: "書式", exact: true })).toBeVisible();
});

test("moves the view by dragging and zooms with the wheel", async ({ page }) => {
  await openFlow(page, 2);
  const before = await at(page, 0, 0.5, 0.5);
  await drag(page, [700, 700], [620, 640]);
  const moved = await at(page, 0, 0.5, 0.5);
  expect(moved[0]).toBeCloseTo(before[0] - 80);
  expect(moved[1]).toBeCloseTo(before[1] - 60);
  await expect(page.getByRole("button", { name: "ここから発表" })).toBeVisible(); // Keeps the selection.

  // Zooms around the pointer, so that the point below it stays in place.
  const [center, right] = [await at(page, 0, 0.5, 0.5), await at(page, 0, 1, 0.5)];
  await page.mouse.move(...center);
  await page.mouse.wheel(0, -200);
  await expect.poll(async () => (await at(page, 0, 1, 0.5))[0]).toBeGreaterThan(right[0] + 20);
  expect((await at(page, 0, 0.5, 0.5))[0]).toBeCloseTo(center[0], 0);
  await page.mouse.wheel(0, 200);
  await expect.poll(async () => (await at(page, 0, 1, 0.5))[0]).toBeCloseTo(right[0], 0);

  await page.mouse.click(700, 760);
  await expect(page.getByRole("button", { name: "自動で整列" })).toBeVisible();
  await page.keyboard.press("Control+0");
  const [a, b] = [await at(page, 0, 0, 0), await at(page, 1, 1, 1)];
  await page.keyboard.down("Shift");
  await drag(page, [a[0] - 5, a[1] - 40], [b[0] - 20, b[1] + 30]);
  await page.keyboard.up("Shift");
  await page.keyboard.press("Delete");
  await expect(slides(page)).toHaveCount(1);
});

/** Two presses at the same moment, so that the second one always meets the movement started by the first. */
const pressTwice = (page: Page, key: string) =>
  page.evaluate((k) => [0, 1].forEach(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }))), key);

test("presents with a camera flight, goes back and ends", async ({ page }) => {
  await openFlow(page, 3);
  await page.getByRole("button", { name: "発表", exact: true }).click();
  await expect(stage(page)).toHaveAttribute("data-moving", "false");
  const first = await stage(page).getAttribute("data-slide");
  const ids = await page.evaluate(() => (window as unknown as { __planaPlayer: { last: { doc: { slideOrder: string[] } } } }).__planaPlayer.last.doc.slideOrder);
  await page.screenshot({ path: "test-results/present.png" });
  const moved = await watchMovement(page);
  await page.keyboard.press("ArrowRight");
  await expect.poll(moved).toBe(true);
  await page.waitForTimeout(600);
  await page.screenshot({ path: "test-results/camera.png" });
  await expect(stage(page)).toHaveAttribute("data-moving", "false");
  expect(await stage(page).getAttribute("data-slide")).not.toBe(first);

  // Nothing is drawn while a slide just stands there.
  const frames = () => page.evaluate(() => (window as unknown as { __planaPlayer: { frames: number } }).__planaPlayer.frames);
  await page.waitForTimeout(300);
  const idle = await frames();
  await page.waitForTimeout(600);
  expect(await frames()).toBe(idle);

  await page.keyboard.press("ArrowLeft");
  await expect(stage(page)).toHaveAttribute("data-slide", first ?? "");
  // A second press skips to the end of the running transition.
  for (const index of [1, 2]) {
    await pressTwice(page, " ");
    await expect(stage(page)).toHaveAttribute("data-moving", "false");
    await expect(stage(page)).toHaveAttribute("data-slide", ids[index] ?? "");
  }
  await page.keyboard.press("Space");
  await expect(page.getByText("発表は終わりです")).toBeVisible();
  await page.keyboard.press("Space");
  await expect(stage(page)).toHaveCount(0);
  await expect(page.getByRole("complementary", { name: "つながり" })).toBeVisible();
});

for (const name of ["フェード", "スライド", "ワイプ", "ズーム", "カメラ移動"]) {
  test(`previews the transition ${name}`, async ({ page }) => {
    await openFlow(page, 2);
    await page.mouse.click(...(await at(page, 0, 0.5, 0.5)));
    await page.getByRole("region", { name: "次のスライド" }).getByRole("listitem").getByRole("button").click();
    await page.getByRole("group", { name: "切り替え効果" }).getByRole("button", { name }).click();
    await page.getByRole("button", { name: "詳細設定" }).click();
    await page.waitForTimeout(200);
    if (name === "カメラ移動") await page.screenshot({ path: "test-results/easing.png" });
    const moved = await watchMovement(page);
    await page.getByRole("button", { name: "プレビュー" }).click();
    await expect.poll(moved).toBe(true);
    await expect(stage(page)).toHaveCount(0);
    await expect(page.getByRole("complementary", { name: "つながり" })).toBeVisible();
  });
}
