/** Everything that can be started by a key or by its name. The keys can be changed by the user. */
import type { MessageKey } from "@/i18n/messages";
import { platform } from "@/platform";
import * as actions from "./actions";
import { insertChart } from "./chartActions";
import { pasteAt } from "./clipboard";
import { redoChange, undoChange } from "./documentStore";
import { editorStore, present, selectedNodes, setView, type Tool } from "./editorStore";
import { selectAllSlides } from "./flowActions";
import { finishPen, undoPenPoint } from "./pathTools";
import { goHome, openWithDialog, saveProject } from "./project";
import { createComponent, toggleStack } from "./reuseActions";
import { settingsStore, updateSettings } from "./settings";
import { insertTable } from "./tableActions";

export interface CanvasCommands { fit(): void; zoomBy(factor: number): void; cancelGesture(): boolean }
let canvas: CanvasCommands | null = null;
export const setCanvas = (next: CanvasCommands | null) => void (canvas = next);

export const COMMAND_GROUPS = ["file", "edit", "insert", "arrange", "view", "present"] as const;
export interface Command {
  id: string;
  group: (typeof COMMAND_GROUPS)[number];
  label: MessageKey;
  /** As in "Ctrl+Shift+K". */
  key?: string;
  run: () => void;
  /** Slides are shown one at a time, or all of them in the flow. Without it, both. */
  view?: "slide" | "flow";
  /** Without it, the command is always possible. */
  when?: () => boolean;
  /** Also while something is typed: everywhere, or only in a text on the slide. */
  typing?: "anywhere" | "text";
  /** Holding the key down does it only once. */
  once?: boolean;
}

const inFlow = () => editorStore.getState().view === "flow";
const some = (count: number) => () => selectedNodes().length >= count;
const hasText = () => editorStore.getState().editing !== null || selectedNodes().some((n) => n.type === "text" || n.type === "table" || n.type === "chart");

function setTool(tool: Tool): void {
  finishPen();
  editorStore.setState({ tool });
}
const tool = (id: Tool, key: string, label: MessageKey): Command =>
  ({ id: `tool.${id}`, group: "insert", label, key, run: () => setTool(id), ...(id !== "select" && id !== "hand" && { view: "slide" }) });

function start(slideId: string | null): void {
  actions.finishTextEditing();
  present(slideId);
}
const panel = (tab: "format" | "motion") => () => {
  const { rightOpen, rightTab } = settingsStore.getState();
  updateSettings({ rightOpen: !(rightOpen && rightTab === tab), rightTab: tab });
};
const files = { when: () => platform.hasFiles, typing: "anywhere", once: true } as const;

const ALIGN = { left: "alignLeft", center: "alignCenter", right: "alignRight", top: "alignTop", middle: "alignMiddle", bottom: "alignBottom" } as const;

export const COMMANDS: readonly Command[] = [
  { id: "palette", group: "view", label: "palette", key: "Ctrl+K", typing: "anywhere", once: true, run: () => editorStore.setState({ paletteOpen: true }) },
  { id: "save", group: "file", label: "save", key: "Ctrl+S", run: () => void saveProject(), ...files },
  { id: "saveAs", group: "file", label: "saveAs", key: "Ctrl+Shift+S", run: () => void saveProject(true), ...files },
  { id: "open", group: "file", label: "openFile", key: "Ctrl+O", run: () => void openWithDialog(), ...files },
  { id: "versions", group: "file", label: "versions", run: () => editorStore.setState({ versionsOpen: true }), when: () => platform.hasFiles },
  {
    id: "export", group: "file", label: "exportMenu", key: "Ctrl+E", typing: "anywhere", once: true,
    run: () => {
      actions.finishTextEditing();
      editorStore.setState({ exportOpen: true });
    },
  },
  { id: "home", group: "file", label: "home", run: () => void goHome() },
  { id: "settings", group: "file", label: "settings", run: () => editorStore.setState({ settingsOpen: "main" }) },
  { id: "shortcuts", group: "file", label: "shortcuts", run: () => editorStore.setState({ settingsOpen: "shortcuts" }) },

  { id: "undo", group: "edit", label: "undo", key: "Ctrl+Z", run: () => void (undoPenPoint() || undoChange()) },
  { id: "redo", group: "edit", label: "redo", key: "Ctrl+Shift+Z", run: redoChange },
  {
    id: "duplicate", group: "edit", label: "duplicate", key: "Ctrl+D",
    run: () => (inFlow() ? editorStore.getState().flowSelection.forEach(actions.duplicateSlide) : actions.duplicateSelection()),
  },
  { id: "selectAll", group: "edit", label: "selectAll", key: "Ctrl+A", run: () => (inFlow() ? selectAllSlides : actions.selectAll)() },
  { id: "paste", group: "edit", label: "paste", view: "slide", run: () => void pasteAt() },
  { id: "bold", group: "edit", label: "toggleBold", key: "Ctrl+B", view: "slide", typing: "text", once: true, when: hasText, run: () => actions.toggleText("bold") },
  { id: "italic", group: "edit", label: "toggleItalic", key: "Ctrl+I", view: "slide", typing: "text", once: true, when: hasText, run: () => actions.toggleText("italic") },
  { id: "underline", group: "edit", label: "toggleUnderline", key: "Ctrl+U", view: "slide", typing: "text", once: true, when: hasText, run: () => actions.toggleText("underline") },

  tool("select", "V", "toolSelect"),
  tool("hand", "H", "toolHand"),
  tool("text", "T", "toolText"),
  tool("rectangle", "R", "rectangle"),
  tool("ellipse", "O", "ellipse"),
  tool("line", "L", "line"),
  tool("pen", "P", "pen"),
  tool("pencil", "B", "pencil"),
  { id: "table", group: "insert", label: "table", view: "slide", run: () => insertTable([["", "", ""], ["", "", ""], ["", "", ""]]) },
  { id: "chart", group: "insert", label: "chart", view: "slide", run: () => insertChart("column") },
  { id: "icons", group: "insert", label: "icons", view: "slide", run: () => editorStore.setState({ iconsOpen: true }) },
  { id: "addSlide", group: "insert", label: "addSlide", run: () => actions.addSlide() },

  { id: "group", group: "arrange", label: "group", key: "Ctrl+G", view: "slide", when: some(2), run: actions.groupSelection },
  { id: "ungroup", group: "arrange", label: "ungroup", key: "Ctrl+Shift+G", view: "slide", when: some(1), run: actions.ungroupSelection },
  { id: "toFront", group: "arrange", label: "toFront", key: "Ctrl+Shift+]", view: "slide", when: some(1), run: () => actions.restackSelection("front") },
  { id: "forward", group: "arrange", label: "forward", key: "Ctrl+]", view: "slide", when: some(1), run: () => actions.restackSelection("forward") },
  { id: "backward", group: "arrange", label: "backward", key: "Ctrl+[", view: "slide", when: some(1), run: () => actions.restackSelection("backward") },
  { id: "toBack", group: "arrange", label: "toBack", key: "Ctrl+Shift+[", view: "slide", when: some(1), run: () => actions.restackSelection("back") },
  { id: "autoLayout", group: "arrange", label: "stack", key: "Shift+A", view: "slide", when: some(1), run: toggleStack },
  { id: "component", group: "arrange", label: "makeComponent", key: "Ctrl+Shift+K", view: "slide", when: some(1), run: () => createComponent() },
  ...(["left", "center", "right", "top", "middle", "bottom"] as const).map((a): Command => (
    { id: `align.${a}`, group: "arrange", label: ALIGN[a], view: "slide", when: some(1), run: () => actions.alignSelection(a) })),

  { id: "flow", group: "view", label: "flow", key: "F", run: () => setView(inFlow() ? "slide" : "flow") },
  { id: "zoomIn", group: "view", label: "zoomIn", key: "Ctrl++", run: () => canvas?.zoomBy(1.25) },
  { id: "zoomOut", group: "view", label: "zoomOut", key: "Ctrl+-", run: () => canvas?.zoomBy(0.8) },
  { id: "zoomFit", group: "view", label: "zoomFit", key: "Ctrl+0", run: () => canvas?.fit() },
  { id: "format", group: "view", label: "format", run: panel("format") },
  { id: "motion", group: "view", label: "motion", run: panel("motion") },
  { id: "notes", group: "view", label: "notes", view: "slide", run: () => updateSettings({ notesOpen: !settingsStore.getState().notesOpen }) },
  { id: "timeline", group: "view", label: "motionTimeline", view: "slide", run: () => updateSettings({ timelineOpen: !settingsStore.getState().timelineOpen }) },

  { id: "present", group: "present", label: "presentFromStart", key: "F5", typing: "anywhere", once: true, run: () => start(null) },
  { id: "presentHere", group: "present", label: "presentFromHere", key: "Shift+F5", typing: "anywhere", once: true, run: () => start(editorStore.getState().slideId) },
];

/** Whether the command does something right now. */
export const isPossible = (c: Command) => (c.view === undefined || c.view === editorStore.getState().view) && (c.when?.() ?? true);

const known = new Map(COMMANDS.map((c) => [c.id, c]));

/** What the user has chosen, or the usual key. Null: none. */
export function keyOf(id: string, own: Readonly<Record<string, string | null>> = settingsStore.getState().shortcuts): string | null {
  const chosen = own[id];
  return chosen === undefined ? (known.get(id)?.key ?? null) : chosen;
}

/** Marks that need Shift on some keyboards, by the key they are on. */
const SHIFTED: Record<string, string> = { "{": "[", "}": "]", "=": "+", ";": "+", _: "-" };

/** The name of a combination, or null while only Ctrl or Shift is held. */
export function comboOf(e: Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "shiftKey" | "altKey" | "metaKey">): string | null {
  // With Alt, many keyboards write other characters.
  if (e.altKey || e.metaKey || ["Control", "Shift", "Alt", "Meta", "Process", "Dead", "Unidentified"].includes(e.key)) return null;
  const digit = /^Digit(\d)$/.exec(e.code)?.[1];
  const key = digit ?? (e.key === " " ? "Space" : e.key.length === 1 ? (e.ctrlKey ? (SHIFTED[e.key] ?? e.key) : e.key).toUpperCase() : e.key);
  // The plus sign itself says that Shift may be needed.
  const shift = e.shiftKey && !(e.ctrlKey && key === "+");
  return `${e.ctrlKey ? "Ctrl+" : ""}${shift ? "Shift+" : ""}${key}`;
}

/** These always do the same, so that nobody gets stuck. */
const FIXED = /^(Ctrl\+)?(Shift\+)?(Escape|Enter|Tab|Delete|Backspace|Space|Arrow\w+|Page\w+|Home|End|CapsLock|ContextMenu|F1[12])$|^Ctrl\+(Shift\+)?[CVXY]$|^Ctrl\+(Shift\+)?W$/;
export const isAllowed = (combo: string) => !FIXED.test(combo);

export const commandFor = (combo: string): Command | undefined => COMMANDS.find((c) => keyOf(c.id) === combo) ?? (combo === "Ctrl+Y" ? known.get("redo") : undefined);

/** Gives a command another key, and takes that key away from the one that had it. Undefined: as usual. */
export function setShortcut(id: string, combo: string | null | undefined): void {
  const shortcuts = { ...settingsStore.getState().shortcuts, [id]: combo === undefined ? (known.get(id)?.key ?? null) : combo };
  const now = keyOf(id, shortcuts);
  for (const c of COMMANDS) if (now !== null && c.id !== id && keyOf(c.id, shortcuts) === now) shortcuts[c.id] = null;
  // Only what differs is kept.
  updateSettings({ shortcuts: Object.fromEntries(Object.entries(shortcuts).filter(([key, value]) => known.has(key) && value !== (known.get(key)?.key ?? null))) });
}
