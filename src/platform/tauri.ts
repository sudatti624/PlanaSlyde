import { Channel, convertFileSrc, invoke, type InvokeArgs, type InvokeOptions } from "@tauri-apps/api/core";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { z } from "zod";
import { decodeFrame, encodeFrame } from "./frame";
import { PlatformError, type FoundUpdate, type LiveBridge, type LiveCommand, type LiveStatus, type McpBridge, type McpEvent, type McpStatus, type Platform, type PlatformErrorCode, type Presentation, type ProjectVersion, type RecentProject, type RecoverySnapshot, type SourceFile } from "./types";

async function call<T>(command: string, args?: InvokeArgs, options?: InvokeOptions): Promise<T> {
  try {
    return await invoke<T>(command, args, options);
  } catch (e) {
    if (typeof e === "object" && e !== null && "code" in e && "message" in e)
      throw new PlatformError(e.code as PlatformErrorCode, String(e.message));
    throw new PlatformError("unknown", String(e));
  }
}

/** Large files travel in parts, so that they are never in memory as a whole. WebView2 hands over about
 * 22 MB in a second and the window waits meanwhile, so the parts are small. */
const PART = 1 << 20;

const quietly = (p: Promise<unknown>) => void p.catch((e: unknown) => console.warn(e));

const mcp: McpBridge = {
  listen: (handler) => quietly(getCurrentWebviewWindow().listen<McpEvent>("mcp", (e) => handler(e.payload))),
  ready: (tools) => call<McpStatus>("mcp_ready", { tools }),
  status: () => call<McpStatus>("mcp_status"),
  configure: (enabled, port) => call<McpStatus>("mcp_configure", { enabled, port }),
  addClient: (name) => call("mcp_add_client", { name }),
  rotateToken: (id) => call("mcp_rotate_token", { id }),
  removeClient: (id) => call<McpStatus>("mcp_remove_client", { id }),
  setPermissions: (id, permissions) => call<McpStatus>("mcp_set_permissions", { id, permissions }),
  reply: (id, reply) => call("mcp_reply", { id, reply }),
  test: () => call<boolean>("mcp_test"),
  setup: (client) => call("mcp_setup", { client }),
  install: (client, token) => call("mcp_install", { client, token }),
};

const live: LiveBridge = {
  listen: (handler) => quietly(getCurrentWebviewWindow().listen<LiveCommand>("live", (e) => handler(e.payload))),
  ready: () => call<LiveStatus>("live_ready"),
  status: () => call<LiveStatus>("live_status"),
  configure: (enabled, port) => call<LiveStatus>("live_configure", { enabled, port }),
  createKey: (role) => call<string>("live_create_key", { role }),
  picture: (name, bytes) => call("live_picture", bytes, { headers: { name } }),
  document: (document) => call("live_document", { document }),
  cue: (cue, status) => call("live_cue", { cue, status }),
};

const storedSchema = z.record(z.string(), z.object({ name: z.string(), size: z.number() }));

/** The backend keeps video and audio already, see src-tauri/src/office.rs. Only their beginning arrives here. */
function presentation(frame: ArrayBuffer): Presentation {
  const { files } = decodeFrame(frame);
  const list = storedSchema.parse(JSON.parse(new TextDecoder().decode(files.get("media.json"))));
  files.delete("media.json");
  const media = new Map(Object.entries(list).map(([path, { name, size }]): [string, SourceFile] => {
    const head = new Uint8Array(files.get(path) ?? []);
    const [hash = "", known] = name.split(".");
    return [path, {
      name: path.slice(path.lastIndexOf("/") + 1), size, head: () => Promise.resolve(head), bytes: () => Promise.reject(new PlatformError("bad-request", "Not a picture")),
      store: (extension) => (extension === known ? Promise.resolve(hash) : Promise.reject(new PlatformError("invalid-file", "The file is something else than its name says"))),
    }];
  }));
  return { files, media };
}

export const tauriPlatform: Platform = {
  hasFiles: true,
  mcp,
  live,
  exports: {
    pick: (kind, suggested) => call("pick_export", { kind, suggested }),
    write: (data) => call("write_export", data),
    writeAt: (data, position) => call("write_export", data, { headers: { position: String(position) } }),
    writePresentation: (files, media) => call("write_presentation", encodeFrame({ files, media: new Set(media.keys()) })),
    finish: (keep) => call("finish_export", { keep }),
  },
  media: {
    pick: async (label, extensions) =>
      (await call<{ name: string; size: number; head: number[] }[]>("pick_media", { label, extensions })).map(({ name, size, head }, index) => ({
        name, size,
        head: () => Promise.resolve(Uint8Array.from(head)),
        bytes: async () => new Uint8Array(await call<ArrayBuffer>("read_picked", { index })),
        store: (extension) => call<string>("take_picked", { index, extension }),
      })),
    async store(file, extension, onProgress) {
      await call("begin_media");
      try {
        for (let at = 0; at < file.size; at += PART) {
          await call("write_media", new Uint8Array(await file.slice(at, at + PART).arrayBuffer()));
          onProgress(Math.min(1, (at + PART) / file.size));
        }
      } catch (e) {
        await call("cancel_media").catch(console.warn);
        throw e;
      }
      return call<string>("finish_media", { extension });
    },
    url: (name) => convertFileSrc(name, "media"),
  },
  presenter: {
    open: (id, title) => call("open_presenter", { id, title }),
    swap: () => call("swap_displays"),
    close: () => call("close_presenter"),
  },
  listFonts: () => call<string[]>("list_fonts"),
  fontFile: async (family, weight, italic) => {
    const bytes = new Uint8Array(await call<ArrayBuffer>("font_file", { family, weight, italic }));
    const [index = 0, simulated = 0] = bytes;
    // Two bytes tell which font of the file it is, and what the system would make up.
    return bytes.length > 2 ? { data: bytes.slice(2), index, bold: (simulated & 1) !== 0, slanted: (simulated & 2) !== 0 } : null;
  },
  launchFile: () => call("launch_file"),
  pickProject: () => call("pick_project"),
  pickSavePath: (suggested) => call("pick_save_path", { suggested }),
  readProject: async (path) => decodeFrame(await call<ArrayBuffer>("read_project", { path })),
  parseProject: async (bytes) => decodeFrame(await call<ArrayBuffer>("parse_project", bytes)),
  readPresentation: async (path) => presentation(await call<ArrayBuffer>("read_presentation", { path })),
  parsePresentation: async (bytes) => presentation(await call<ArrayBuffer>("parse_presentation", bytes)),
  writeProject: (path, project) => call("write_project", encodeFrame(project, path)),
  listRecent: () => call<RecentProject[]>("list_recent"),
  removeRecent: (path) => call("remove_recent", { path }),
  recentThumbnail: async (path) => new Uint8Array(await call<ArrayBuffer>("recent_thumbnail", { path })),
  storeRecovery: (path, project) => call("store_recovery", encodeFrame(project, path ?? undefined)),
  clearRecovery: () => call("clear_recovery"),
  findRecovery: () => call<RecoverySnapshot | null>("find_recovery"),
  readRecovery: async (id) => decodeFrame(await call<ArrayBuffer>("read_recovery", { id })),
  discardRecovery: (id) => call("discard_recovery", { id }),
  versions: {
    list: (path) => call<ProjectVersion[]>("list_versions", { path }),
    read: async (path, id) => decodeFrame(await call<ArrayBuffer>("read_version", { path, id })),
    keep: (path) => call("keep_version", { path }),
    clear: (path) => call("clear_versions", { path }),
  },
  updates: {
    supported: () => call<boolean>("updates_supported"),
    find: () => call<FoundUpdate | null>("find_update"),
    install: (onProgress) => call("install_update", { progress: new Channel<number>(onProgress) }),
  },
  openUrl: (url) => call("open_url", { url }),
  setTitle: (title) => quietly(getCurrentWindow().setTitle(title)),
  setFullscreen: (on) => getCurrentWindow().setFullscreen(on),
  setTheme: (theme) => quietly(getCurrentWindow().setTheme(theme)),
  onCloseRequested: (mayClose) =>
    quietly(
      getCurrentWindow().onCloseRequested(async (event) => {
        if (!(await mayClose())) event.preventDefault();
      }),
    ),
};
