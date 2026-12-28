import type { Files } from "@/engine/serialize";

export interface RecentProject { path: string; title: string; openedAt: number }

export interface RecoverySnapshot { id: string; path: string | null; savedAt: number }

export type PlatformErrorCode =
  | "not-found" | "io" | "invalid-file" | "newer-version" | "limit-exceeded" | "access-denied" | "bad-request" | "unknown";

export class PlatformError extends Error {
  override name = "PlatformError";
  constructor(readonly code: PlatformErrorCode, message: string) {
    super(message);
  }
}

/** Everything the app needs from the operating system. */
export interface Platform {
  /** False in a plain browser, where projects can be edited but not stored. */
  readonly hasFiles: boolean;
  launchFile(): Promise<string | null>;
  pickProject(): Promise<string | null>;
  pickSavePath(suggested: string): Promise<string | null>;
  readProject(path: string): Promise<Files>;
  parseProject(bytes: Uint8Array): Promise<Files>;
  writeProject(path: string, files: Files): Promise<void>;
  listRecent(): Promise<RecentProject[]>;
  removeRecent(path: string): Promise<void>;
  recentThumbnail(path: string): Promise<Uint8Array>;
  storeRecovery(path: string | null, files: Files): Promise<void>;
  clearRecovery(): Promise<void>;
  /** Unsaved work of an app that did not end normally. */
  findRecovery(): Promise<RecoverySnapshot | null>;
  readRecovery(id: string): Promise<Files>;
  discardRecovery(id: string): Promise<void>;
  setTitle(title: string): void;
  setFullscreen(on: boolean): Promise<void>;
  setTheme(theme: "light" | "dark" | null): void;
  /** The handler returns true when the window may close. */
  onCloseRequested(mayClose: () => Promise<boolean>, hasChanges: () => boolean): void;
}
