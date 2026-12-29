import type { FontFile } from "@/engine/fonts";
import type { Files } from "@/engine/serialize";

export interface RecentProject { path: string; title: string; openedAt: number }

/** An earlier state of a saved project. The id is the time when it was replaced. */
export interface ProjectVersion { id: number; size: number }

export interface RecoverySnapshot { id: string; path: string | null; savedAt: number }

export type PlatformErrorCode =
  | "not-found" | "io" | "invalid-file" | "newer-version" | "limit-exceeded" | "access-denied" | "bad-request" | "unknown";

export class PlatformError extends Error {
  override name = "PlatformError";
  constructor(readonly code: PlatformErrorCode, message: string) {
    super(message);
  }
}

export const MCP_PERMISSIONS = ["read", "preview", "slides", "objects", "flow", "assets", "deleteObjects", "deleteSlides", "project", "export"] as const;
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
  resource: string | null;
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
  /** The program itself, and the settings file of an AI application that `install` would change. Null: only by hand. */
  setup(client: string): Promise<{ program: string; file: string | null }>;
  /** Adds the connection to that file. */
  install(client: string, token: string): Promise<void>;
}

/** view shows the slides, control sends commands. Each has a key of its own. */
export type LiveRole = "view" | "control";
export interface LiveStatus { enabled: boolean; running: boolean; port: number; hasViewKey: boolean; hasControlKey: boolean; viewers: number; controllers: number }
/** Slides and branches are counted from 1. */
export type LiveCommand = { type: "start" | "next" | "back" | "restart" | "media" | "end" } | { type: "choose" | "goTo"; number: number };

/** The server that shows the presentation to other programs on this computer. */
export interface LiveBridge {
  listen(handler: (command: LiveCommand) => void): void;
  /** Starts the server if it is switched on. */
  ready(): Promise<LiveStatus>;
  status(): Promise<LiveStatus>;
  configure(enabled: boolean, port: number): Promise<LiveStatus>;
  /** Replaces the key, which is returned only here. */
  createKey(role: LiveRole): Promise<string>;
  picture(name: string, bytes: Uint8Array): Promise<void>;
  /** Begins a presentation. Null ends it. */
  document(message: string | null): Promise<void>;
  /** What is on the screen, for viewers and for controllers. */
  cue(message: string | null, status: string | null): Promise<void>;
}

/** A project as it is stored. Video and audio are only named, their content stays outside of the web view. */
export interface StoredProject { files: Files; media: ReadonlySet<string> }

/** A file on its way into the project, from wherever it comes. */
export interface SourceFile {
  name: string;
  size: number;
  /** The first bytes, which tell the format. */
  head(): Promise<Uint8Array>;
  bytes(): Promise<Uint8Array<ArrayBuffer>>;
  /** Keeps a copy of video or audio until the app ends. Returns the SHA-256 of its content. */
  store(extension: string, onProgress: (part: number) => void): Promise<string>;
}

/** Video and audio files. They are played from where the platform keeps them. */
export interface MediaFiles {
  /** Asks for files. Null where the page has to do that itself. */
  readonly pick: ((label: string, extensions: readonly string[]) => Promise<SourceFile[]>) | null;
  /** For files that were dropped or pasted. Large ones take longer this way. One at a time. */
  store(file: Blob, extension: string, onProgress: (part: number) => void): Promise<string>;
  /** Address for a player. The name is the hash and the extension. */
  url(name: string): string;
}

/** Files that are written but never read again. One at a time. */
export interface Exports {
  /** Asks for the place. pngs creates a new folder. Null when the user cancels. */
  pick(kind: "pdf" | "png" | "pngs" | "pptx" | "mp4" | "webm" | "gif", suggested: string): Promise<string | null>;
  /** Continues the file. With pngs, every call adds a complete one. */
  write(data: Uint8Array): Promise<void>;
  /** Puts data at a place in the file, or replaces what is there. Not beyond its end. */
  writeAt(data: Uint8Array, position: number): Promise<void>;
  /** All parts of a PowerPoint file at once. Video and audio by their path, with the names of the stored files. */
  writePresentation(files: Files, media: ReadonlyMap<string, string>): Promise<void>;
  /** Without keep, everything written so far is removed. */
  finish(keep: boolean): Promise<void>;
}

/** The parts of a PowerPoint file. Video and audio can be taken in from `media`. */
export interface Presentation { files: Files; media: ReadonlyMap<string, SourceFile> }

/** The second window during a presentation. */
export interface PresenterWindow {
  /** Resolves with the number of displays, or null when it could not be opened. */
  open(id: string, title: string): Promise<number | null>;
  swap(): Promise<void>;
  close(): Promise<void>;
}

export interface FoundUpdate { version: string; notes: string }

/** Newer versions of the app. */
export interface Updates {
  /** False for builds that cannot check signatures. */
  supported(): Promise<boolean>;
  find(): Promise<FoundUpdate | null>;
  /** Installs what was found last. The app ends when it succeeds. */
  install(onProgress: (part: number) => void): Promise<void>;
}

/** Everything the app needs from the operating system. */
export interface Platform {
  /** False in a plain browser, where projects can be edited but not stored. */
  readonly hasFiles: boolean;
  /** Null where no server can run. */
  readonly mcp: McpBridge | null;
  readonly live: LiveBridge | null;
  readonly updates: Updates | null;
  readonly exports: Exports;
  readonly media: MediaFiles;
  readonly presenter: PresenterWindow;
  /** Names of the installed font families. */
  listFonts(): Promise<string[]>;
  /** The file of an installed font. Null when there is no such font, undefined when it cannot be read. */
  fontFile(family: string, weight: number, italic: boolean): Promise<FontFile | null | undefined>;
  launchFile(): Promise<string | null>;
  pickProject(): Promise<string | null>;
  pickSavePath(suggested: string): Promise<string | null>;
  readProject(path: string): Promise<StoredProject>;
  parseProject(bytes: Uint8Array): Promise<StoredProject>;
  readPresentation(path: string): Promise<Presentation>;
  parsePresentation(bytes: Uint8Array): Promise<Presentation>;
  writeProject(path: string, project: StoredProject): Promise<void>;
  listRecent(): Promise<RecentProject[]>;
  removeRecent(path: string): Promise<void>;
  recentThumbnail(path: string): Promise<Uint8Array>;
  storeRecovery(path: string | null, project: StoredProject): Promise<void>;
  clearRecovery(): Promise<void>;
  /** Unsaved work of an app that did not end normally. */
  findRecovery(): Promise<RecoverySnapshot | null>;
  readRecovery(id: string): Promise<StoredProject>;
  discardRecovery(id: string): Promise<void>;
  /** Earlier states of a project that is saved at a path. */
  readonly versions: {
    list(path: string): Promise<ProjectVersion[]>;
    read(path: string, id: number): Promise<StoredProject>;
    /** Keeps the file as it is now. */
    keep(path: string): Promise<void>;
    clear(path: string): Promise<void>;
  };
  /** Shows a web page or a new mail in the program for it. */
  openUrl(url: string): Promise<void>;
  setTitle(title: string): void;
  setFullscreen(on: boolean): Promise<void>;
  setTheme(theme: "light" | "dark" | null): void;
  /** The handler returns true when the window may close. */
  onCloseRequested(mayClose: () => Promise<boolean>, hasChanges: () => boolean): void;
}
