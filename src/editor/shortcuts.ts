import { createComponent, toggleStack } from "./reuseActions";
import * as actions from "./actions";
import { openChartData } from "./chartActions";
import { removeAnimation } from "./animationActions";
import { animationPreview, stopAnimationPreview } from "./animationPreview";
import { handleCopy, handlePaste } from "./clipboard";
import { redoChange, sealHistory, undoChange } from "./documentStore";
import { editorStore, present, selectedNodes, selectSlides, setView, type Tool } from "./editorStore";
import { deleteFlowSelection, nudgeSlides, selectAllSlides } from "./flowActions";
import { clearCells, editSelectedCell, stepCell } from "./tableActions";
import { editPoints, endPathEditing, finishPen, removeSelectedPoint, undoPenPoint } from "./pathTools";
import { openWithDialog, saveProject } from "./project";

export interface CanvasCommands { fit(): void; zoomBy(factor: number): void; cancelGesture(): boolean }

const TOOL_KEYS: Record<string, Tool> = { v: "select", h: "hand", t: "text", r: "rectangle", o: "ellipse", l: "line", p: "pen", b: "pencil" };
export const shortcutOf = (tool: Tool) => Object.entries(TOOL_KEYS).find(([, value]) => value === tool)?.[0]?.toUpperCase();

const TEXT_KEYS = { b: "bold", i: "italic", u: "underline" } as const;
const isTextKey = (key: string): key is keyof typeof TEXT_KEYS => key in TEXT_KEYS;

const inFlow = () => editorStore.getState().view === "flow";
const isTyping = (target: EventTarget | null) => target instanceof HTMLElement && target.closest("input, textarea, [contenteditable]") !== null;
const isBlocked = (target: EventTarget | null) =>
  editorStore.getState().confirm !== null || (target instanceof HTMLElement && target.closest("[role=dialog], [role=menu]") !== null);

function withControl(key: string, e: KeyboardEvent, canvas: CanvasCommands): boolean {
  switch (key) {
    case "z":
      if (e.shiftKey || !undoPenPoint()) (e.shiftKey ? redoChange : undoChange)();
      return true;
    case "y":
      redoChange();
      return true;
    case "g":
      if (!inFlow()) (e.shiftKey ? actions.ungroupSelection : actions.groupSelection)();
      return true;
    case "k":
      if (!e.shiftKey || inFlow()) return false;
      createComponent();
      return true;
    case "d":
      if (inFlow()) editorStore.getState().flowSelection.forEach(actions.duplicateSlide);
      else actions.duplicateSelection();
      return true;
    case "a":
      (inFlow() ? selectAllSlides : actions.selectAll)();
      return true;
    case "]":
      actions.restackSelection(e.shiftKey ? "front" : "forward");
      return true;
    case "[":
      actions.restackSelection(e.shiftKey ? "back" : "backward");
      return true;
    case "0":
      canvas.fit();
      return true;
    case "+":
    case "=":
    case ";":
      canvas.zoomBy(1.25);
      return true;
    case "-":
      canvas.zoomBy(0.8);
      return true;
    default:
      return false;
  }
}

function plain(key: string, e: KeyboardEvent, canvas: CanvasCommands): boolean {
  const flow = inFlow();
  const step = (e.shiftKey ? 10 : 1) * (flow ? 20 : 1);
  const nudge = flow ? nudgeSlides : actions.nudgeSelection;
  switch (key) {
    case "delete":
    case "backspace": {
      if (undoPenPoint() || removeSelectedPoint()) return true;
      // In the lists of animations, only the animation goes, not its object.
      const { animationId } = editorStore.getState();
      if (animationId && e.target instanceof HTMLElement && e.target.closest("[data-motion]")) removeAnimation(animationId);
      else if (flow || !clearCells()) (flow ? deleteFlowSelection : actions.deleteSelection)();
      return true;
    }
    case "enter": {
      // On a focused control, Enter belongs to the control.
      if (flow || (e.target instanceof HTMLElement && e.target.closest("button, a, summary, [role=button]"))) return false;
      if (finishPen() || endPathEditing()) return true;
      const [node, ...others] = selectedNodes();
      if (node?.type === "path" && others.length === 0 && !node.locked) {
        editPoints();
        return true;
      }
      if (node?.type === "table" && others.length === 0) return editSelectedCell();
      if (node?.type === "chart" && others.length === 0 && !node.locked) {
        openChartData(node.id);
        return true;
      }
      if (node?.type !== "text" || node.locked || others.length > 0) return false;
      actions.startTextEditing(node);
      return true;
    }
    case "escape":
      if (animationPreview.getState().poses) stopAnimationPreview();
      else if (!canvas.cancelGesture()) {
        if (finishPen() || endPathEditing()) return true;
        if (editorStore.getState().tool !== "select") editorStore.setState({ tool: "select" });
        else if (flow) selectSlides([]);
        else if (editorStore.getState().cells) editorStore.setState({ cells: null });
        else actions.leaveGroup();
      }
      return true;
    case "arrowleft":
      if (flow || !stepCell(0, -1, e.shiftKey)) nudge(-step, 0);
      return true;
    case "arrowright":
      if (flow || !stepCell(0, 1, e.shiftKey)) nudge(step, 0);
      return true;
    case "arrowup":
      if (flow || !stepCell(-1, 0, e.shiftKey)) nudge(0, -step);
      return true;
    case "arrowdown":
      if (flow || !stepCell(1, 0, e.shiftKey)) nudge(0, step);
      return true;
    case "pageup":
      actions.stepSlide(-1);
      return true;
    case "pagedown":
      actions.stepSlide(1);
      return true;
    case "a":
      if (!e.shiftKey || flow) return false;
      toggleStack();
      return true;
    case "f":
      if (e.shiftKey || e.altKey) return false;
      setView(flow ? "slide" : "flow");
      return true;
  }
  // Someone who types with a cell selected does not want another tool.
  if (editorStore.getState().cells && key in TOOL_KEYS) return false;
  const tool = e.shiftKey || e.altKey ? undefined : TOOL_KEYS[key];
  if (flow && tool !== "select" && tool !== "hand") return false;
  if (tool) {
    finishPen();
    editorStore.setState({ tool });
  }
  return tool !== undefined;
}

export function installShortcuts(canvas: CanvasCommands): () => void {
  const abort = new AbortController();
  const { signal } = abort;
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.isComposing || isBlocked(e.target)) return;
    const key = e.key.toLowerCase();
    if (key === "f5" && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      actions.finishTextEditing();
      present(e.shiftKey ? editorStore.getState().slideId : null);
      return;
    }
    if (e.ctrlKey && !e.altKey && !e.shiftKey && key === "e") {
      e.preventDefault();
      actions.finishTextEditing();
      editorStore.setState({ exportOpen: true });
      return;
    }
    // File commands also work while typing.
    if (e.ctrlKey && !e.altKey && (key === "s" || key === "o")) {
      e.preventDefault();
      if (!e.repeat) void (key === "s" ? saveProject(e.shiftKey) : openWithDialog());
      return;
    }
    // They also work while a text on the slide is being edited.
    if (e.ctrlKey && !e.altKey && !e.shiftKey && isTextKey(key) && (editorStore.getState().editing !== null || !isTyping(e.target))) {
      e.preventDefault();
      if (!inFlow() && !e.repeat) actions.toggleText(TEXT_KEYS[key]);
      return;
    }
    if (isTyping(e.target)) return;
    // Arrow keys belong to focused widgets such as sliders and tabs.
    const widget = e.target instanceof HTMLElement && e.target.closest("[role=slider], [role=tab], [role=radio], [role=separator]");
    if (widget && key.startsWith("arrow")) return;
    if (e.ctrlKey && !e.altKey ? withControl(key, e, canvas) : !e.ctrlKey && !e.metaKey && plain(key, e, canvas)) e.preventDefault();
  };
  window.addEventListener("keydown", onKeyDown, { signal });
  window.addEventListener("keyup", (e) => e.key.startsWith("Arrow") && sealHistory(), { signal });
  const clipboard = (handler: (e: ClipboardEvent) => void) => (e: ClipboardEvent) => {
    if (!isTyping(e.target) && !isBlocked(e.target) && !inFlow()) handler(e);
  };
  document.addEventListener("copy", clipboard((e) => handleCopy(e, false)), { signal });
  document.addEventListener("cut", clipboard((e) => handleCopy(e, true)), { signal });
  document.addEventListener("paste", clipboard(handlePaste), { signal });
  return () => abort.abort();
}
