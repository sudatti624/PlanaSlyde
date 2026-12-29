import { storeZip } from "@/engine/pptx/zip";
import { PlatformError, type Platform } from "./types";

const unavailable = () => Promise.reject(new PlatformError("unknown", "File access requires the desktop app"));

let download: { kind: Parameters<Platform["exports"]["pick"]>[0]; name: string; parts: Uint8Array<ArrayBuffer>[] } | null = null;
const mediaUrls = new Map<string, string>();
let presenter: Window | null = null;

function save(parts: Uint8Array<ArrayBuffer>[], name: string): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob(parts));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

/** Used when the UI runs in a browser for development and UI tests. */
export const webPlatform: Platform = {
  hasFiles: false,
  mcp: null,
  live: null,
  updates: null,
  exports: {
    pick: (kind, suggested) => {
      download = { kind, name: suggested, parts: [] };
      return Promise.resolve(suggested);
    },
    write: (data) => {
      download?.parts.push(new Uint8Array(data));
      return Promise.resolve();
    },
    writeAt: (data, position) => {
      let start = 0;
      for (const part of download?.parts ?? []) {
        const from = Math.max(position, start);
        const to = Math.min(position + data.length, start + part.length);
        if (from < to) part.set(data.subarray(from - position, to - position), from - start);
        start += part.length;
      }
      if (position + data.length > start) download?.parts.push(new Uint8Array(data.subarray(start - position)));
      return Promise.resolve();
    },
    writePresentation: async (files, media) => {
      const all = new Map(files);
      for (const [path, name] of media) all.set(path, new Uint8Array(await (await fetch(mediaUrls.get(name) ?? "")).arrayBuffer()));
      download?.parts.push(new Uint8Array(storeZip(all)));
    },
    finish: (keep) => {
      const { kind, name, parts } = download ?? { kind: "pdf", name: "", parts: [] };
      download = null;
      if (!keep) return Promise.resolve();
      if (kind === "pngs") parts.forEach((part, i) => save([part], `${name} ${String(i + 1).padStart(3, "0")}.png`));
      else save(parts, `${name}.${kind}`);
      return Promise.resolve();
    },
  },
  media: {
    pick: null,
    async store(file, extension, onProgress) {
      const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
      const id = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
      mediaUrls.set(`${id}.${extension}`, URL.createObjectURL(file));
      onProgress(1);
      return id;
    },
    url: (name) => mediaUrls.get(name) ?? "",
  },
  presenter: {
    open: (id) => {
      presenter = window.open(`?presenter=${id}`, "planaslyde-presenter", "width=1100,height=700");
      return Promise.resolve(presenter && 1);
    },
    swap: () => Promise.resolve(),
    close: () => {
      presenter?.close();
      presenter = null;
      return Promise.resolve();
    },
  },
  // A browser does not tell. These come with Windows, which is enough for the tests.
  // The browser keeps its fonts to itself.
  fontFile: () => Promise.resolve(undefined),
  listFonts: () => Promise.resolve(["Arial", "Georgia", "Times New Roman", "Wingdings"]),
  launchFile: () => Promise.resolve(null),
  pickProject: () => Promise.resolve(null),
  pickSavePath: () => Promise.resolve(null),
  readProject: unavailable,
  parseProject: unavailable,
  readPresentation: unavailable,
  parsePresentation: unavailable,
  writeProject: unavailable,
  listRecent: () => Promise.resolve([]),
  removeRecent: () => Promise.resolve(),
  recentThumbnail: unavailable,
  storeRecovery: unavailable,
  clearRecovery: () => Promise.resolve(),
  findRecovery: () => Promise.resolve(null),
  readRecovery: unavailable,
  discardRecovery: () => Promise.resolve(),
  versions: { list: () => Promise.resolve([]), read: unavailable, keep: unavailable, clear: () => Promise.resolve() },
  openUrl: (url) => {
    window.open(url, "_blank", "noopener,noreferrer");
    return Promise.resolve();
  },
  setTitle: (title) => {
    document.title = title;
  },
  setFullscreen: async (on) => {
    if (on) await document.documentElement.requestFullscreen();
    else if (document.fullscreenElement) await document.exitFullscreen();
  },
  setTheme: () => undefined,
  onCloseRequested: (_mayClose, hasChanges) => {
    window.addEventListener("beforeunload", (e) => {
      if (hasChanges()) e.preventDefault();
    });
  },
};
