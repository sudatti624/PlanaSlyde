import { invoke, type InvokeArgs, type InvokeOptions } from "@tauri-apps/api/core";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { decodeFrame, encodeFrame } from "./frame";
import { PlatformError, type McpBridge, type McpEvent, type McpStatus, type Platform, type PlatformErrorCode, type RecentProject, type RecoverySnapshot } from "./types";

async function call<T>(command: string, args?: InvokeArgs, options?: InvokeOptions): Promise<T> {
  try {
    return await invoke<T>(command, args, options);
  } catch (e) {
    if (typeof e === "object" && e !== null && "code" in e && "message" in e)
      throw new PlatformError(e.code as PlatformErrorCode, String(e.message));
    throw new PlatformError("unknown", String(e));
  }
}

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
};

export const tauriPlatform: Platform = {
  hasFiles: true,
  mcp,
  exports: {
    pick: (kind, suggested) => call("pick_export", { kind, suggested }),
    write: (data) => call("write_export", data),
    finish: (keep) => call("finish_export", { keep }),
  },
  presenter: {
    open: (id, title) => call("open_presenter", { id, title }),
    swap: () => call("swap_displays"),
    close: () => call("close_presenter"),
  },
  listFonts: () => call<string[]>("list_fonts"),
  launchFile: () => call("launch_file"),
  pickProject: () => call("pick_project"),
  pickSavePath: (suggested) => call("pick_save_path", { suggested }),
  readProject: async (path) => decodeFrame(await call<ArrayBuffer>("read_project", { path })),
  parseProject: async (bytes) => decodeFrame(await call<ArrayBuffer>("parse_project", bytes)),
  writeProject: (path, files) => call("write_project", encodeFrame(files, path)),
  listRecent: () => call<RecentProject[]>("list_recent"),
  removeRecent: (path) => call("remove_recent", { path }),
  recentThumbnail: async (path) => new Uint8Array(await call<ArrayBuffer>("recent_thumbnail", { path })),
  storeRecovery: (path, files) => call("store_recovery", encodeFrame(files, path ?? undefined)),
  clearRecovery: () => call("clear_recovery"),
  findRecovery: () => call<RecoverySnapshot | null>("find_recovery"),
  readRecovery: async (id) => decodeFrame(await call<ArrayBuffer>("read_recovery", { id })),
  discardRecovery: (id) => call("discard_recovery", { id }),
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
