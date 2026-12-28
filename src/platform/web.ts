import { PlatformError, type Platform } from "./types";

const unavailable = () => Promise.reject(new PlatformError("unknown", "File access requires the desktop app"));

/** Used when the UI runs in a browser for development and UI tests. */
export const webPlatform: Platform = {
  hasFiles: false,
  mcp: null,
  launchFile: () => Promise.resolve(null),
  pickProject: () => Promise.resolve(null),
  pickSavePath: () => Promise.resolve(null),
  readProject: unavailable,
  parseProject: unavailable,
  writeProject: unavailable,
  listRecent: () => Promise.resolve([]),
  removeRecent: () => Promise.resolve(),
  recentThumbnail: unavailable,
  storeRecovery: unavailable,
  clearRecovery: () => Promise.resolve(),
  findRecovery: () => Promise.resolve(null),
  readRecovery: unavailable,
  discardRecovery: () => Promise.resolve(),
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
