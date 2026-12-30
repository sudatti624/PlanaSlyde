import { spawn } from "node:child_process";
/** Connects to the release build the way an AI application does. */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { answerDialog, EXE, launch } from "./desktop-app";
import { findOverflow } from "./overflow";
import { createPlanaFile } from "./plana-file";

const PORT = 6299;
const URL = `http://127.0.0.1:${PORT}/mcp`;
const store = join(process.env.APPDATA ?? "", "org.planaslyde.app", "mcp.json");

let folder: string;
let previous: Buffer | null;
test.beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), "plana-mcp-"));
  previous = existsSync(store) ? readFileSync(store) : null;
  writeFileSync(store, JSON.stringify({ enabled: false, port: PORT, clients: [] }));
});
test.afterAll(() => {
  if (previous) writeFileSync(store, previous);
  else rmSync(store, { force: true });
  rmSync(folder, { recursive: true, force: true });
});

interface CallResult { isError?: boolean; structuredContent?: Record<string, unknown>; content: { type: string; text?: string; data?: string; mimeType?: string }[] }

test("lets an AI application build, check, preview and undo", async () => {
  const file = join(folder, "mcp.plana");
  writeFileSync(file, createPlanaFile({ slides: 1, nodesPerSlide: 1 }));
  const app = await launch(file, 9351);
  const { page } = app;
  try {
    await expect(fetch(URL)).rejects.toThrow(); // Off by default.
    await page.getByRole("button", { name: "設定", exact: true }).click();
    await page.getByRole("button", { name: "AI 連携(MCP): 設定を開く" }).click();
    await page.getByRole("switch").click();
    await expect(page.getByText(URL)).toBeVisible();
    await page.getByRole("button", { name: "接続テスト" }).click();
    await expect(page.getByText("正常に応答しています")).toBeVisible();
    await page.getByRole("button", { name: "追加", exact: true }).click();
    await page.getByRole("menuitem", { name: "Claude Code" }).click();
    const command = await page.getByRole("dialog").locator("pre").innerText();
    const token = /Bearer (plana_[0-9a-f]{64})/.exec(command)?.[1] ?? "";
    expect(token).not.toBe("");
    expect(readFileSync(store, "utf8")).not.toContain(token);
    expect(await findOverflow(page)).toEqual([]);
    await page.getByRole("button", { name: "設定できたので閉じる" }).click();
    expect(await findOverflow(page)).toEqual([]);
    await page.getByRole("dialog").getByRole("button", { name: /Claude Code/ }).click();
    await page.screenshot({ path: "test-results/mcp-settings.png" });
    await page.getByRole("button", { name: "閉じる" }).click();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    let id = 0;
    const rpc = async (method: string, params: object) => {
      const response = await fetch(URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", Authorization: `Bearer ${token}`, "MCP-Protocol-Version": "2025-11-25" },
        body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
      });
      expect(response.status).toBe(200);
      const body = await response.text();
      return (JSON.parse(body.slice(body.indexOf("{"), body.lastIndexOf("}") + 1)) as { result: unknown }).result;
    };
    const call = async (name: string, args: object = {}) => (await rpc("tools/call", { name, arguments: args })) as CallResult;
    const ok = async (name: string, args: object = {}) => {
      const result = await call(name, args);
      expect(result.isError, JSON.stringify(result.content[0]?.text)).toBeFalsy();
      return result.structuredContent as Record<string, unknown> & { ids: string[]; revision: number };
    };

    const { tools } = (await rpc("tools/list", {})) as { tools: { name: string; inputSchema: { type: string } }[] };
    expect(tools.length).toBeGreaterThan(20);
    expect(tools.every((x) => x.inputSchema.type === "object")).toBe(true);

    // Several changes in one transaction are a single undo step.
    await ok("transaction", { action: "begin" });
    const added = await ok("add_slides", {
      slides: [
        { name: "はじめに", background: { type: "linear", angle: 30, opacity: 1, stops: [{ offset: 0, color: "#EDE8FB" }, { offset: 1, color: "#CFEFFA" }] }, objects: [
          { type: "shape", shape: "rectangle", x: 140, y: 300, width: 16, height: 300, fill: "#8068F5", cornerRadius: 8 },
          { type: "text", text: "AI と一緒につくる、\nプレゼンテーション", x: 200, y: 290, width: 1500, style: { fontSize: 112, fontWeight: 700, lineHeight: 1.3 } },
          { type: "text", text: "画面を見ながら、いつでも元に戻せます", x: 200, y: 640, width: 1400, style: { fontSize: 44, color: "#4A4458", italic: true, list: "bullet" } },
        ] },
        { name: "まとめ", objects: [{ type: "text", text: "はみ出す文字", x: 1700, y: 900, width: 600 }] },
      ],
    });
    const [intro, summary] = added.ids as [string, string];
    const issues = (await ok("check_slides", { slideIds: added.ids })) as unknown as { slides: { slideId: string; issues: { kind: string; objectId: string }[] }[] };
    expect(issues.slides).toMatchObject([{ slideId: summary, issues: [{ kind: "outside" }] }]);
    await ok("update_objects", { slideId: summary, objects: [{ id: issues.slides[0]?.issues[0]?.objectId, x: 200, y: 200 }] });
    expect(((await ok("check_slides")) as unknown as { slides: { slideId: string }[] }).slides.map((s) => s.slideId)).not.toContain(summary);
    const { objects } = (await ok("get_slide", { slideId: intro })) as unknown as { objects: { id: string }[] };
    expect(objects[2]).toMatchObject({ style: { italic: true, underline: false, list: "bullet" } });
    await ok("set_animations", { slideId: intro, mode: "replace", animations: objects.map((o, i) => ({ objectId: o.id, kind: "in", preset: i === 0 ? "wipe" : "move", trigger: i === 0 ? "after" : "with", delay: i * 150 })) });
    expect((await ok("get_slide", { slideId: intro })).animations).toMatchObject([{ preset: "wipe", delay: 0 }, { preset: "move", delay: 150 }, { preset: "move", delay: 300 }]);
    expect((await call("set_animations", { slideId: intro, mode: "append", animations: [{ objectId: objects[0]?.id, kind: "in", preset: "pulse" }] })).isError).toBe(true);
    await ok("set_transitions", { transition: { duration: 900, tilt: 5 } });
    await ok("transaction", { action: "commit" });

    const preview = await call("get_slide_preview", { slideId: intro, width: 1280, format: "png" });
    const picture = preview.content.find((c) => c.type === "image");
    const png = Buffer.from(picture?.data ?? "", "base64");
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect(png.readUInt32BE(16)).toBe(1280);
    writeFileSync("test-results/mcp-preview.png", png);
    await page.getByRole("button", { name: /^はじめに/ }).click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: "test-results/mcp-activity.png" });

    await page.getByRole("status", { name: "AI 連携(MCP)" }).getByRole("button", { name: "取り消す" }).click();
    await expect(page.getByRole("button", { name: /\(1\/1\)$/ })).toBeVisible();
    await page.keyboard.press("Control+Shift+z");
    await expect(page.getByRole("button", { name: /\(3\/3\)$/ })).toBeVisible();

    // The whole flow, the look, and the same results as resources.
    const map = await call("get_flow_preview", { width: 1000, format: "png" });
    const mapPng = Buffer.from(map.content.find((c) => c.type === "image")?.data ?? "", "base64");
    expect(mapPng.readUInt32BE(16)).toBeGreaterThan(300);
    writeFileSync("test-results/mcp-flow.png", mapPng);
    const design = (await ok("get_design")) as unknown as { colors: { value: string }[]; installedFonts: string[]; transitions: string[] };
    expect(design.colors.map((c) => c.value)).toContain("#8068F5");
    expect(design.installedFonts.length).toBeGreaterThan(5);
    expect(design.transitions).toContain("morph");
    const { resources } = (await rpc("resources/list", {})) as { resources: { uri: string }[] };
    expect(resources.map((r) => r.uri).sort()).toEqual(["planaslyde://checks", "planaslyde://design", "planaslyde://flow", "planaslyde://project"]);
    const { contents } = (await rpc("resources/read", { uri: `planaslyde://slides/${summary}` })) as { contents: { text: string }[] };
    expect(JSON.parse(contents[0]?.text ?? "")).toMatchObject({ id: summary, name: "まとめ" });

    // The program itself as a go-between for applications that only start programs.
    const relay = spawn(EXE, ["--mcp-stdio"], { env: { ...process.env, PLANASLYDE_TOKEN: token }, stdio: ["pipe", "pipe", "ignore"] });
    let output = "";
    relay.stdout.on("data", (d: Buffer) => (output += d.toString("utf8")));
    const ended = new Promise((done) => relay.once("exit", done));
    relay.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "test", version: "1" } } })}\n`);
    relay.stdin.end(`${JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "get_project", arguments: {} } })}\n`);
    await ended;
    const answers = output.trim().split("\n").map((line) => JSON.parse(line) as { id: number; result: CallResult & { serverInfo?: { name: string } } });
    expect(answers[0]?.result.serverInfo?.name).toBe("planaslyde");
    expect(answers[1]).toMatchObject({ id: 2, result: { structuredContent: { slides: [{}, { id: intro }, { id: summary }] } } });

    // Exports ask first, and the user chooses the place.
    const asked = ok("export_presentation", { format: "pdf" });
    await page.getByRole("button", { name: "今回だけ許可" }).click();
    expect(await asked).toMatchObject({ state: "running" });
    const pdf = join(folder, "ai.pdf");
    await answerDialog(app.process.pid, pdf, "1001");
    await expect(page.getByText("書き出しました")).toBeVisible({ timeout: 20_000 });
    expect(readFileSync(pdf).subarray(0, 5).toString()).toBe("%PDF-");
    const state = ok("export_presentation", { action: "status" });
    await page.getByRole("button", { name: "今回だけ許可" }).click();
    expect(await state).toMatchObject({ state: "done" });
    await page.getByRole("dialog", { name: "書き出す" }).getByRole("button", { name: "閉じる" }).last().click();

    // Tables: made, filled and restructured.
    const { ids: [tableId] } = await ok("add_objects", { slideId: summary, objects: [
      { type: "table", x: 200, y: 400, width: 1200, columnWidths: [2, 1, 1], stripe: "#F0ECFB", cells: [["項目", "今年", "昨年"], ["売上", "120", "100"], ["利益", "30", "20"]] },
    ] });
    expect(await ok("edit_table", { slideId: summary, objectId: tableId, change: { action: "insert", axis: "row", index: 3 } })).toMatchObject({ rows: 4, columns: 3 });
    await ok("edit_table", { slideId: summary, objectId: tableId, change: { action: "merge", row: 3, column: 1, colSpan: 2 } });
    await ok("update_objects", { slideId: summary, objects: [{ id: tableId, cells: [{ row: 3, column: 0, text: "合計" }, { row: 3, column: 1, text: "270", fill: "#FFDE45", style: { fontWeight: 700, align: "center" } }] }] });
    const made = ((await ok("get_slide", { slideId: summary })) as unknown as { objects: { id: string; columns: number[]; cells: object[][] }[] }).objects.find((o) => o.id === tableId);
    expect(made?.columns).toEqual([600, 300, 300]);
    expect(made?.cells[3]).toMatchObject([{ text: "合計" }, { text: "270", colSpan: 2, fill: "#FFDE45", style: { fontWeight: 700, align: "center" } }, {}]);
    expect((await call("edit_table", { slideId: summary, objectId: tableId, change: { action: "delete", axis: "column", index: 0, count: 3 } })).content[0]?.text).toContain("has to remain");
    expect((await call("update_objects", { slideId: summary, objects: [{ id: tableId, cells: [{ row: 9, column: 0, text: "x" }] }] })).content[0]?.text).toContain("There is no cell");
    const sheet = await call("get_slide_preview", { slideId: summary, width: 1280, format: "png" });
    writeFileSync("test-results/mcp-table.png", Buffer.from(sheet.content.find((c) => c.type === "image")?.data ?? "", "base64"));

    // Charts.
    expect((await ok("find_icons", { query: "電話", limit: 50 })).names).toContain("phone");
    const { ids: drawnIds } = await ok("add_objects", { slideId: summary, objects: [
      { type: "path", d: "M1500 100L1700 100L1600 250Z", fill: "#FF5798", blend: "multiply" }, { type: "icon", icon: "phone", x: 1500, y: 300, size: 120, color: "#8068F5" },
    ] });
    const outlines = ((await ok("get_slide", { slideId: summary })).objects as Record<string, unknown>[]).filter((o) => drawnIds.includes(o.id as string));
    expect(outlines).toMatchObject([{ type: "path", d: "M0 0L200 0L100 150L0 0Z", x: 1500, height: 150, stroke: null, blend: "multiply" }, { type: "path", name: "phone", width: 120, scaleStroke: true }]);
    await ok("history", { action: "undo" });
    // Layouts, components and masters.
    const { ids: cardIds } = await ok("add_objects", { slideId: summary, objects: [
      { type: "shape", shape: "rectangle", x: 100, y: 500, width: 600, height: 300, fill: "#EDE8FB" }, { type: "text", text: "一", x: 130, y: 530, width: 200 }, { type: "text", text: "二", x: 130, y: 640, width: 300 },
    ] });
    await ok("set_auto_layout", { slideId: summary, objectIds: cardIds, direction: "column", gap: 10, padding: 24, align: "start" });
    const { ids: [componentId] } = await ok("create_component", { slideId: summary, objectIds: cardIds, name: "カード" });
    const { ids: useIds } = await ok("add_component", { slideId: intro, componentId, x: 1500, y: 800 });
    await ok("update_objects", { slideId: summary, objects: [{ id: cardIds[0], fill: "#FFD84D" }] });
    await ok("update_component", { slideId: summary, objectIds: cardIds });
    const cards = (await ok("get_slide", { slideId: intro })).objects as Record<string, unknown>[];
    expect(cards.find((o) => o.id === useIds[0])).toMatchObject({ width: 348, fill: { color: "#FFD84D" }, part: { component: componentId } });
    const { ids: [masterId] } = await ok("create_master", { name: "共通", background: "#F7F4FF" });
    await ok("add_objects", { slideId: masterId, objects: [{ type: "text", text: "{page} / {pages}", x: 1600, y: 1000, width: 250 }] });
    await ok("set_master", { masterId });
    expect(await ok("get_project")).toMatchObject({ components: [{ name: "カード" }], masters: [{ name: "共通" }] });
    expect((await call("duplicate_slide", { slideId: masterId })).isError).toBe(true);
    for (let i = 0; i < 9; i++) await ok("history", { action: "undo" });
    expect(await ok("get_project")).toMatchObject({ components: [], masters: [] });
    const { ids: [chartId] } = await ok("add_objects", { slideId: summary, objects: [
      { type: "chart", kind: "column", x: 200, y: 640, width: 1200, height: 400, categories: ["春", "夏"], series: [{ name: "今年", values: [3, 5] }, { name: "昨年", values: [2, null] }] },
    ] });
    await ok("update_objects", { slideId: summary, objects: [{ id: chartId, kind: "bar", labels: true, style: { fontSize: 24 } }] });
    const { objects: drawn } = (await ok("get_slide", { slideId: summary })) as unknown as { objects: { id: string }[] };
    expect(drawn.find((o) => o.id === chartId)).toMatchObject({ kind: "bar", labels: true, legend: "top", style: { fontSize: 24, fontFamily: "sans" } });
    expect((await call("update_objects", { slideId: summary, objects: [{ id: chartId, categories: ["春"] }] })).content[0]?.text).toContain("Every series needs 1 values");
    expect((await call("update_objects", { slideId: summary, objects: [{ id: tableId, kind: "bar" }] })).content[0]?.text).toContain("does not apply");
    const graph = await call("get_slide_preview", { slideId: summary, width: 1280, format: "png" });
    writeFileSync("test-results/mcp-chart.png", Buffer.from(graph.content.find((c) => c.type === "image")?.data ?? "", "base64"));

    // Video can only be added by the user. How it plays is open to everyone.
    await page.getByRole("button", { name: /\(3\/3\)$/ }).click();
    await page.locator('input[type="file"]').setInputFiles("e2e/media/colors.mp4");
    const film = async () => ((await ok("get_slide", { slideId: summary })) as unknown as { objects: { id: string; type: string }[] }).objects.find((o) => o.type === "video");
    await expect.poll(async () => (await film())?.type).toBe("video");
    const filmId = (await film())?.id;
    await ok("update_objects", { slideId: summary, objects: [{ id: filmId, playback: { start: "click", from: 500 }, cornerRadius: 20 }] });
    expect(await film()).toMatchObject({ playback: { start: "click", from: 500, to: null, volume: 1 }, cornerRadii: [20, 20, 20, 20] });
    expect((await call("update_objects", { slideId: summary, objects: [{ id: filmId, playback: { to: 100 } }] })).content[0]?.text).toContain("later than from");
    expect((await call("update_objects", { slideId: summary, objects: [{ id: filmId, across: true }] })).content[0]?.text).toContain("does not apply");

    // Mistakes are explained and change nothing.
    const stale = await call("update_slide", { slideId: intro, name: "x", ifRevision: added.revision });
    expect(stale).toMatchObject({ isError: true });
    expect((await call("add_objects", { slideId: intro, objects: [{ type: "text", text: "x", x: 0, y: 0, width: 10, evil: 1 }] })).content[0]?.text).toContain("Invalid arguments");
    expect((await call("get_slide", { slideId: "nope" })).isError).toBe(true);

    // Rolling back leaves what was there before.
    await ok("transaction", { action: "begin" });
    await ok("duplicate_slide", { slideId: intro });
    await ok("update_slide", { slideId: intro, name: "変更" });
    await ok("transaction", { action: "rollback" });
    await expect(page.getByRole("button", { name: /^はじめに \(2\/3\)$/ })).toBeVisible();

    // The user's own steps are out of reach.
    await page.getByRole("button", { name: "スライドを追加", exact: true }).click();
    expect((await call("history", { action: "undo" })).isError).toBe(true);

    // Deleting waits for the user.
    const refused = call("delete_slides", { slideIds: [summary] });
    await expect(page.getByRole("dialog", { name: "Claude Code の操作を許可しますか?" })).toBeVisible();
    await expect(page.getByRole("list", { name: "対象" })).toContainText("まとめ");
    await expect(page.getByRole("button", { name: "拒否" })).toBeFocused();
    await page.screenshot({ path: "test-results/mcp-approval.png" });
    await page.getByRole("button", { name: "拒否" }).click();
    expect((await refused).isError).toBe(true);
    // Ids can be anything. The question has to appear all the same.
    const odd = call("delete_objects", { slideId: "constructor", objectIds: ["x"] });
    await page.getByRole("button", { name: "拒否" }).click();
    expect((await odd).isError).toBe(true);
    const allowed = call("delete_slides", { slideIds: [summary] });
    await page.getByRole("button", { name: "今回だけ許可" }).click();
    expect((await allowed).isError).toBeFalsy();
    await expect(page.getByRole("button", { name: /\(3\/3\)$/ })).toBeVisible();

    // A picture, then the end of all connections.
    await ok("add_image", { slideId: intro, data: png.toString("base64"), x: 1200, y: 700, width: 480, cornerRadius: 24 });
    await page.getByRole("status", { name: "AI 連携(MCP)" }).getByRole("button", { name: "すべて切断" }).click();
    await expect.poll(() => fetch(URL).then(() => "up", () => "down")).toBe("down");
    expect(app.errors).toEqual([]);
  } finally {
    await app.close();
  }
});
