import { comboOf, commandFor, isPossible, setCanvas, type CanvasCommands } from "./commands";
import * as actions from "./actions";
import { openChartData } from "./chartActions";
import { removeAnimation } from "./animationActions";
import { animationPreview, stopAnimationPreview } from "./animationPreview";
import { handleCopy, handlePaste } from "./clipboard";
import { sealHistory } from "./documentStore";
import { editorStore, selectedNodes, selectSlides } from "./editorStore";
import { deleteFlowSelection, nudgeSlides } from "./flowActions";
import { clearCells, editSelectedCell, stepCell } from "./tableActions";
import { editPoints, endPathEditing, finishPen, removeSelectedPoint, undoPenPoint } from "./pathTools";

const inFlow = () => editorStore.getState().view === "flow";
const isTyping = (target: EventTarget | null) => target instanceof HTMLElement && target.closest("input, textarea, [contenteditable]") !== null;
const isBlocked = (target: EventTarget | null) =>
  editorStore.getState().confirm !== null || (target instanceof HTMLElement && target.closest("[role=dialog], [role=menu]") !== null);

/** Keys that always do the same. Everything else is in `commands.ts`. */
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
    default:
      return false;
  }
}

export function installShortcuts(canvas: CanvasCommands): () => void {
  setCanvas(canvas);
  const abort = new AbortController();
  const { signal } = abort;
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.isComposing || isBlocked(e.target)) return;
    const combo = comboOf(e);
    const command = combo === null ? undefined : commandFor(combo);
    const typing = isTyping(e.target);
    if (command && typing && command.typing !== "anywhere" && !(command.typing === "text" && editorStore.getState().editing !== null)) return;
    // Someone who types with a cell selected does not want another tool.
    if (command && !(editorStore.getState().cells && !e.ctrlKey && e.key.length === 1)) {
      const possible = isPossible(command);
      if (possible || e.ctrlKey) e.preventDefault();
      if (possible && !(command.once && e.repeat)) command.run();
      return;
    }
    if (typing || e.ctrlKey || e.metaKey) return;
    // Arrow keys belong to focused widgets such as sliders and tabs.
    const key = e.key.toLowerCase();
    const widget = e.target instanceof HTMLElement && e.target.closest("[role=slider], [role=tab], [role=radio], [role=separator]");
    if (widget && key.startsWith("arrow")) return;
    if (plain(key, e, canvas)) e.preventDefault();
  };
  window.addEventListener("keydown", onKeyDown, { signal });
  window.addEventListener("keyup", (e) => e.key.startsWith("Arrow") && sealHistory(), { signal });
  const clipboard = (handler: (e: ClipboardEvent) => void) => (e: ClipboardEvent) => {
    if (!isTyping(e.target) && !isBlocked(e.target) && !inFlow()) handler(e);
  };
  document.addEventListener("copy", clipboard((e) => handleCopy(e, false)), { signal });
  document.addEventListener("cut", clipboard((e) => handleCopy(e, true)), { signal });
  document.addEventListener("paste", clipboard(handlePaste), { signal });
  return () => {
    setCanvas(null);
    abort.abort();
  };
}
