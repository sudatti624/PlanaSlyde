import { isTauri } from "@tauri-apps/api/core";
import { tauriPlatform } from "./tauri";
import type { Platform } from "./types";
import { webPlatform } from "./web";

export * from "./types";
export const platform: Platform = isTauri() ? tauriPlatform : webPlatform;
