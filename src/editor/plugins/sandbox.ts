/**
 * Runs a plugin in a JavaScript engine of its own (QuickJS as WebAssembly). It has no
 * window, no files, no network and no timers. `call` is its only way out.
 */
import type { QuickJSContext, QuickJSHandle, QuickJSWASMModule } from "quickjs-emscripten-core";

const LIMITS = { memory: 64 << 20, stack: 512 << 10, busy: 5_000, calls: 2_000, text: 4 << 20 } as const;

export interface PluginRun {
  code: string;
  command: string;
  language: string;
  /** Arguments and result are JSON. A rejection becomes an error that the plugin can catch. */
  call: (tool: string, args: string) => Promise<string>;
}

const PRELUDE = `(() => {
  const send = globalThis.__send;
  delete globalThis.__send;
  const { parse, stringify } = JSON;
  const call = async (tool, args = {}) => parse(await send(String(tool), stringify(args)));
  Object.defineProperty(globalThis, "plana", { value: Object.freeze({ call, language: globalThis.__language }) });
  delete globalThis.__language;
})()`;

function problem(context: QuickJSContext, handle: QuickJSHandle): Error {
  const error: unknown = context.dump(handle);
  const text = typeof error === "object" && error !== null && "message" in error ? String(error.message) : String(error);
  return new Error(text === "interrupted" ? "The plugin was busy for too long." : text.slice(0, 500));
}

/** Resolves with the text that the plugin returned for the user. */
export function runInSandbox(quickjs: QuickJSWASMModule, { code, command, language, call }: PluginRun): Promise<string> {
  return new Promise((resolve, reject) => {
    const runtime = quickjs.newRuntime();
    runtime.setMemoryLimit(LIMITS.memory);
    runtime.setMaxStackSize(LIMITS.stack);
    let until = 0;
    runtime.setInterruptHandler(() => performance.now() > until);
    const context = runtime.newContext();
    let calls = 0;

    /** Every entry into the engine has its own time limit. Waiting for answers does not count. */
    const enter = <T>(work: () => T): T => {
      until = performance.now() + LIMITS.busy;
      return work();
    };
    const continueJobs = () => {
      const result = enter(() => runtime.executePendingJobs());
      if (result.error) reject(problem(context, result.error));
    };

    const send = context.newFunction("send", (toolHandle, argsHandle) => {
      const [tool, args] = [context.getString(toolHandle), context.getString(argsHandle)];
      const deferred = context.newPromise();
      const settle = (ok: boolean, text: string) => {
        const value = ok ? context.newString(text) : context.newError(text);
        (ok ? deferred.resolve : deferred.reject)(value);
        value.dispose();
        continueJobs();
      };
      if (++calls > LIMITS.calls || args.length > LIMITS.text) reject(new Error("The plugin did too much at once."));
      else call(tool, args).then((text) => settle(true, text), (e: unknown) => settle(false, e instanceof Error ? e.message : String(e))).catch(reject);
      return deferred.handle;
    });
    context.setProp(context.global, "__send", send);
    context.setProp(context.global, "__language", context.newString(language));

    const evaluate = (text: string, name: string): QuickJSHandle | null => {
      const result = enter(() => context.evalCode(text, name));
      if (!result.error) return result.value;
      reject(problem(context, result.error));
      return null;
    };
    if (!evaluate(PRELUDE, "prelude.js") || !evaluate(code, "plugin.js")) return;
    const promise = evaluate(`(async () => { const text = await run(${JSON.stringify(command)}); return typeof text === "string" ? text.slice(0, 500) : ""; })()`, "start.js");
    if (!promise) return;
    context.resolvePromise(promise).then((result) => {
      if (result.error) reject(problem(context, result.error));
      else resolve(context.getString(result.value));
    }, reject);
    continueJobs();
  });
}
