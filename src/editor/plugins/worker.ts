/** One worker for each run, so that a plugin never blocks the window and can be ended at any time. */
import variant from "@jitl/quickjs-wasmfile-release-sync";
import wasm from "@jitl/quickjs-wasmfile-release-sync/wasm?url";
import { newQuickJSWASMModuleFromVariant, newVariant } from "quickjs-emscripten-core";
import { runInSandbox } from "./sandbox";

export type ToWorker = { type: "run"; code: string; command: string; language: string } | { type: "reply"; id: number; ok: boolean; text: string };
export type FromWorker = { type: "call"; id: number; tool: string; args: string } | { type: "end"; ok: boolean; text: string };

const post = (message: FromWorker) => self.postMessage(message);
const waiting = new Map<number, (reply: { ok: boolean; text: string }) => void>();
let lastId = 0;

const call = (tool: string, args: string) =>
  new Promise<string>((resolve, reject) => {
    const id = ++lastId;
    waiting.set(id, ({ ok, text }) => (ok ? resolve(text) : reject(new Error(text))));
    post({ type: "call", id, tool, args });
  });

self.onmessage = ({ data }: MessageEvent<ToWorker>) => {
  if (data.type === "reply") {
    waiting.get(data.id)?.(data);
    waiting.delete(data.id);
    return;
  }
  const { code, command, language } = data;
  void newQuickJSWASMModuleFromVariant(newVariant(variant, { wasmLocation: wasm }))
    .then((quickjs) => runInSandbox(quickjs, { code, command, language, call }))
    .then((text) => post({ type: "end", ok: true, text }), (e: unknown) => post({ type: "end", ok: false, text: e instanceof Error ? e.message : String(e) }));
};
