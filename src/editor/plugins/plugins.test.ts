import { readFileSync } from "node:fs";
import variant from "@jitl/quickjs-wasmfile-release-sync";
import { newQuickJSWASMModuleFromVariant } from "quickjs-emscripten-core";
import { beforeAll, describe, expect, it } from "vitest";
import { readManifest } from "./manifest";
import { callTool } from "./plugins";
import { runInSandbox } from "./sandbox";

const HEAD = { api: 1, id: "a", name: "A", version: "1.0", permissions: ["read"], commands: [{ id: "x", name: "X" }] };
const plugin = (patch: object) => `/* planaslyde-plugin ${JSON.stringify({ ...HEAD, ...patch })} */ function run() {}`;

describe("manifest", () => {
  it("reads the sample", () => {
    expect(readManifest(readFileSync("docs/plugins/contents.js", "utf8"))).toMatchObject({ id: "contents", permissions: ["read", "slides"] });
  });
  it("refuses what it does not know", () => {
    expect(readManifest(plugin({}))).toMatchObject(HEAD);
    for (const patch of [{ api: 2 }, { permissions: ["project"] }, { permissions: ["export"] }, { permissions: ["read", "read"] }, { name: "A\u202Eb" }, { id: "../a" }, { commands: [] }, { more: 1 }])
      expect(readManifest(plugin(patch)), JSON.stringify(patch)).toBeNull();
    expect(readManifest("function run() {}")).toBeNull();
    expect(readManifest(plugin({}) + " ".repeat(100_000))).toBeNull();
  });
});

describe("sandbox", () => {
  let quickjs: Awaited<ReturnType<typeof newQuickJSWASMModuleFromVariant>>;
  beforeAll(async () => void (quickjs = await newQuickJSWASMModuleFromVariant(variant)));
  const run = (code: string, call: (tool: string, args: string) => Promise<string> = () => Promise.resolve("null")) =>
    runInSandbox(quickjs, { code, command: "go", language: "ja", call });

  it("calls tools and returns a text", async () => {
    const code = `async function run(c) { const r = await plana.call("t", { a: "é" }); try { await plana.call("bad"); } catch (e) { return [c, r.b, e.message, plana.language].join(); } }`;
    expect(await run(code, (tool, args) => (tool === "t" ? Promise.resolve(JSON.stringify({ b: (JSON.parse(args) as { a: string }).a })) : Promise.reject(new Error("no"))))).toBe("go,é,no,ja");
  });
  it("offers nothing else", async () => {
    const names = ["window", "self", "fetch", "process", "require", "importScripts", "postMessage", "XMLHttpRequest", "WebSocket", "setTimeout", "__send", "__TAURI_INTERNALS__"];
    expect(await run(`function run() { return ${JSON.stringify(names)}.filter((n) => n in globalThis).join(); }`)).toBe("");
    // The constructor of a function leads only to the engine's own global object.
    expect(await run(`async function run() { return String(await plana.call.constructor("return typeof globalThis.fetch")()); }`)).toBe("undefined");
  });
  it("ends endless loops and too much memory", async () => {
    await expect(run("function run() { for (;;); }")).rejects.toThrow("busy for too long");
    await expect(run("function run() { const a = []; for (;;) a.push(new Array(1e5).fill(1)); }")).rejects.toThrow();
    await expect(run("for (;;);")).rejects.toThrow("busy for too long");
  }, 30_000);
  it("reports errors", async () => {
    await expect(run("function run() { throw new Error('oops'); }")).rejects.toThrow("oops");
    await expect(run("function (")).rejects.toThrow();
    await expect(run("")).rejects.toThrow("run");
  });
});

describe("permissions", () => {
  it("allows only what was granted", async () => {
    await expect(callTool(["read"], "k", "add_slides", "{}")).rejects.toThrow('needs the permission "slides"');
    await expect(callTool(["read", "slides", "objects"], "k", "history", "{}")).rejects.toThrow("There is no tool");
    await expect(callTool(["read"], "k", "save_project", "{}")).rejects.toThrow("needs the permission");
  });
});
