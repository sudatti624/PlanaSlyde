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

export const MCP_PERMISSIONS = ["read", "preview", "slides", "objects", "flow", "assets", "deleteObjects", "deleteSlides", "project"] as const;
export type McpPermission = (typeof MCP_PERMISSIONS)[number];
export type McpLevel = "allow" | "ask" | "deny";
export type McpPermissions = Partial<Record<McpPermission, McpLevel>>;

export interface McpClient { id: string; name: string; permissions: McpPermissions; lastSeen: number | null }
export interface McpStatus { enabled: boolean; running: boolean; port: number; clients: McpClient[] }

export interface McpToolDefinition {
  name: string;
  title: string;
  description: string;
  permission: McpPermission;
  readOnly: boolean;
  destructive: boolean;
  inputSchema: object;
  outputSchema: object;
}

export interface McpCall { id: number; clientId: string; clientName: string; tool: string; arguments: unknown; permission: McpPermission; ask: boolean }
export type McpEvent = ({ type: "call" } & McpCall) | { type: "cancel"; id: number };
export type McpReply = { type: "result"; value: unknown; image?: { data: string; mimeType: string } } | { type: "error"; message: string };

/** The server that lets AI applications edit the open presentation. */
export interface McpBridge {
  listen(handler: (event: McpEvent) => void): void;
  /** Hands over the tools and starts the server if it is switched on. */
  ready(tools: McpToolDefinition[]): Promise<McpStatus>;
  status(): Promise<McpStatus>;
  configure(enabled: boolean, port: number): Promise<McpStatus>;
  /** The token is returned only here. */
  addClient(name: string): Promise<{ id: string; token: string }>;
  rotateToken(id: string): Promise<{ id: string; token: string }>;
  removeClient(id: string): Promise<McpStatus>;
  setPermissions(id: string, permissions: McpPermissions): Promise<McpStatus>;
  reply(id: number, reply: McpReply): Promise<void>;
  test(): Promise<boolean>;
}

/** Files that are written but never read again. One at a time. */
export interface Exports {
  /** Asks for the place. pngs creates a new folder. Null when the user cancels. */
  pick(kind: "pdf" | "png" | "pngs", suggested: string): Promise<string | null>;
  /** Continues the file. With pngs, every call adds a complete one. */
  write(data: Uint8Array): Promise<void>;
  /** Without keep, everything written so far is removed. */
  finish(keep: boolean): Promise<void>;
}

/** The second window during a presentation. */
export interface PresenterWindow {
  /** Resolves with the number of displays, or null when it could not be opened. */
  open(id: string, title: string): Promise<number | null>;
  swap(): Promise<void>;
  close(): Promise<void>;
}

/** Everything the app needs from the operating system. */
export interface Platform {
  /** False in a plain browser, where projects can be edited but not stored. */
  readonly hasFiles: boolean;
  /** Null where no server can run. */
  readonly mcp: McpBridge | null;
  readonly exports: Exports;
  readonly presenter: PresenterWindow;
  /** Names of the installed font families. */
  listFonts(): Promise<string[]>;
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
