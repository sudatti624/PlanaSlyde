/** The installed plugins, and running their commands. */
import { persist } from "zustand/middleware";
import { createStore } from "zustand/vanilla";
import { z } from "zod";
import { createId } from "@/engine/id";
import { documentStore, sealHistory, undoChange } from "../documentStore";
import { notify } from "../editorStore";
import { untilIdle } from "../mcp/session";
import { ToolError, TOOLS } from "../mcp/tools";
import { settingsStore } from "../settings";
import { PLUGIN_LIMITS, readManifest, type PluginManifest, type PluginPermission } from "./manifest";
import type { FromWorker, ToWorker } from "./worker";

export interface Plugin { manifest: PluginManifest; source: string; enabled: boolean }
interface PluginState { plugins: readonly Plugin[]; running: { name: string; stop: () => void } | null }

const MAX_TIME = 120_000;
const stored = z.object({ plugins: z.array(z.object({ source: z.string(), enabled: z.boolean() })).max(PLUGIN_LIMITS.plugins) });

/** They are kept with the app. A presentation never brings any along. */
export const pluginStore = createStore<PluginState>()(
  persist((): PluginState => ({ plugins: [], running: null }), {
    name: "planaslyde.plugins",
    partialize: ({ plugins }) => ({ plugins: plugins.map(({ source, enabled }) => ({ source, enabled })) }),
    merge: (saved, state) => {
      const parsed = stored.safeParse(saved);
      if (!parsed.success) return state;
      return { ...state, plugins: parsed.data.plugins.flatMap((p) => {
        const manifest = readManifest(p.source);
        return manifest ? [{ ...p, manifest }] : [];
      }) };
    },
  }),
);

/** Called after the user has seen the permissions. Replaces an older version of the same plugin. */
export function installPlugin(source: string): boolean {
  const manifest = readManifest(source);
  const others = pluginStore.getState().plugins.filter((p) => p.manifest.id !== manifest?.id);
  if (!manifest || others.length >= PLUGIN_LIMITS.plugins) return false;
  pluginStore.setState({ plugins: [...others, { manifest, source, enabled: true }] });
  return true;
}
export const removePlugin = (id: string) => pluginStore.setState((s) => ({ plugins: s.plugins.filter((p) => p.manifest.id !== id) }));
export const enablePlugin = (id: string, enabled: boolean) => pluginStore.setState((s) => ({ plugins: s.plugins.map((p) => (p.manifest.id === id ? { ...p, enabled } : p)) }));

/** They belong to a conversation with an AI application, and a run is one step anyway. */
const NOT_OFFERED: readonly string[] = ["history", "transaction"];

/** Exported for tests. */
export async function callTool(permissions: readonly PluginPermission[], mergeKey: string, name: string, args: string): Promise<string> {
  const tool = NOT_OFFERED.includes(name) ? undefined : TOOLS.find((x) => x.name === name);
  if (!tool) throw new ToolError(`There is no tool "${name.slice(0, 60)}" for plugins.`);
  if (!permissions.some((p) => p === tool.permission)) throw new ToolError(`${name} needs the permission "${tool.permission}", which the plugin does not have.`);
  if (!tool.readOnly) await untilIdle();
  const { value } = await tool.run(JSON.parse(args), { mergeKey, transaction: () => undefined });
  return JSON.stringify(value);
}

/** Everything the plugin does is one undo step. When it fails, nothing of it stays. */
export async function runPlugin(plugin: Plugin, command: string): Promise<void> {
  if (pluginStore.getState().running) return;
  const { name, permissions } = plugin.manifest;
  const mergeKey = `plugin:${createId()}`;
  const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  const send = (message: ToWorker) => worker.postMessage(message);
  let ended = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  sealHistory();
  try {
    const text = await new Promise<string>((resolve, reject) => {
      pluginStore.setState({ running: { name, stop: () => reject(new Error("Stopped.")) } });
      timer = setTimeout(() => reject(new Error("The plugin took too long.")), MAX_TIME);
      worker.onerror = (e) => reject(new Error(e.message || "The plugin could not be started."));
      worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
        if (data.type === "end") return data.ok ? resolve(data.text) : reject(new Error(data.text));
        const { id, tool, args } = data;
        // One after the other, and nothing once the run is over.
        queue = queue.then(() => (ended ? Promise.reject(new Error("Stopped.")) : callTool(permissions, mergeKey, tool, args))).then(
          (result) => send({ type: "reply", id, ok: true, text: result }),
          (e: unknown) => {
            if (!(e instanceof ToolError)) console.warn(e);
            send({ type: "reply", id, ok: false, text: e instanceof ToolError ? e.message : "PlanaSlyde could not do this." });
          },
        );
      };
      let queue: Promise<void> = Promise.resolve();
      send({ type: "run", code: plugin.source, command, language: settingsStore.getState().language });
    });
    if (text) notify("pluginDone", "pluginSays", { name, text });
  } catch (e) {
    ended = true;
    if (documentStore.getState().history?.mergeKey === mergeKey) undoChange();
    notify("pluginFailed", "pluginSays", { name, text: e instanceof Error ? e.message : String(e) });
  } finally {
    ended = true;
    clearTimeout(timer);
    worker.terminate();
    sealHistory();
    pluginStore.setState({ running: null });
  }
}
