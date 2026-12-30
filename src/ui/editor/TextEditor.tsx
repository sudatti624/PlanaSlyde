import { useEffect, useLayoutEffect, useRef, type CSSProperties } from "react";
import { finishTextEditing, refitWhenFontsReady, shiftList, typeText, type TypedText } from "@/editor/actions";
import type { CanvasController } from "@/editor/CanvasController";
import { readTable } from "@/editor/clipboard";
import { currentSlide, editorStore, type EditorState } from "@/editor/editorStore";
import { editNextCell, pasteCells } from "@/editor/tableActions";
import type { SceneNode, TextNode } from "@/engine/model";
import { cssFontFamily, layoutText, measureLines, placeCell, textBackdrop, underlines } from "@/renderer/text";
import { editText, withText } from "@/engine/richText";
import { useEditor, useSlide, useT } from "../hooks";
import { placeIn, readField, renderText, selectIn, selectionIn, type TextRange } from "./richField";

/** A native text field placed over the canvas, so that input methods work as usual. */
export function TextEditor({ controller }: { controller: CanvasController }) {
  const editing = useEditor((s) => s.editing);
  const node = useSlide()?.nodes.find((n) => n.id === editing?.nodeId);
  if (!editing || !node) return null;
  if (node.type === "text") return <TextField key={node.id} controller={controller} editing={editing} frame={node} node={{ ...node, x: 0, y: 0 }} />;
  const { cell } = editing;
  if (node.type !== "table" || !cell) return null;
  return <TextField key={`${node.id}:${cell.row}:${cell.column}`} controller={controller} editing={editing} frame={node} node={placeCell(node, cell)} />;
}

/** Using these does not end the editing, because they change what is selected in the text. */
const isTool = (target: EventTarget | null) => target instanceof Element && target.closest("[data-text-tools], [data-radix-popper-content-wrapper]") !== null;

/** Typing within this time, in milliseconds, is undone at once. */
const TYPING_PAUSE = 800;
interface Step { typed: TypedText; range: TextRange }

/** Everything the user types goes through the document, which is then shown again. Only input methods write into the page themselves. */
function useTyping(node: TextNode, nodeId: string, root: React.RefObject<HTMLDivElement | null>) {
  const layout = layoutText(node);
  const latest = useRef(node);
  const range = useRef<TextRange>({ start: 0, end: node.text.length });
  const composing = useRef(false);
  /** "going" once a conversion has changed the text. All of it is one step, however long the user looks for the right word. */
  const conversion = useRef<"none" | "new" | "going">("none");
  /** True when `range` is ahead of the page, which is about to be shown again. */
  const moved = useRef(true);
  const steps = useRef<{ past: Step[]; future: Step[]; last: { typing: boolean; time: number; at: number }; kind: "typing" | "other" | "undo"; before: TextRange }>({ past: [], future: [], last: { typing: false, time: 0, at: 0 }, kind: "other", before: { start: 0, end: node.text.length } });

  const setRange = (next: TextRange) => {
    range.current = next;
    const old = editorStore.getState().textRange;
    if (old?.start !== next.start || old.end !== next.end) editorStore.setState({ textRange: next });
  };
  const refit = () => {
    const current = currentSlide()?.nodes.find((n) => n.id === nodeId);
    if (current) void refitWhenFontsReady([current]);
  };
  const change = (typing: boolean, next: TextRange, edit: (n: TextNode) => TypedText) => {
    steps.current.kind = typing ? "typing" : "other";
    steps.current.before = range.current;
    moved.current = true;
    setRange(next);
    typeText(edit);
    refit();
  };
  const insert = ({ start, end }: TextRange, text: string, typing = false) => {
    const clean = text.replace(/\r\n?/g, "\n");
    // The page tells about a new caret only later. This is where it is.
    range.current = { start, end };
    conversion.current = "none";
    change(typing, { start: start + clean.length, end: start + clean.length }, (n) => editText(n, start, end, clean));
  };
  const step = (from: "past" | "future", to: "past" | "future") => {
    const s = steps.current[from].pop();
    if (!s) return;
    steps.current[to].push({ typed: latest.current, range: range.current });
    steps.current.kind = "undo";
    moved.current = true;
    setRange(s.range);
    const { text, spans, levels, style } = s.typed;
    typeText(() => ({ text, spans, levels, style }));
    refit();
  };

  useLayoutEffect(() => {
    const old = latest.current;
    latest.current = node;
    if (old.text !== node.text || old.spans !== node.spans || old.levels !== node.levels || old.style !== node.style) {
      const { past, last, kind, before } = steps.current;
      const typing = kind === "typing";
      if (kind !== "undo") {
        const going = typing && conversion.current === "going";
        if (!going && (!typing || !last.typing || Date.now() - last.time > TYPING_PAUSE || (before.start !== last.at && before.end !== last.at))) past.push({ typed: old, range: before });
        steps.current.future = [];
        if (conversion.current === "new") conversion.current = "going";
      }
      steps.current.last = { typing, time: Date.now(), at: range.current.start };
      steps.current.kind = "other";
      steps.current.before = range.current;
    }
    const field = root.current;
    if (!field || composing.current) return;
    // The page tells about a new selection only later.
    if (!moved.current && document.activeElement === field) range.current = selectionIn(field) ?? range.current;
    moved.current = false;
    renderText(field, node, layout.indents);
    const active = document.activeElement;
    // A button of the tools has done its work. A field in them may still be in use.
    if (active !== field && active instanceof HTMLButtonElement && active.closest("[data-text-tools]")) field.focus({ preventScroll: true });
    if (document.activeElement === field) selectIn(field, range.current);
  }, [node.text, node.spans, node.levels, node.style, layout]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Tools and keys need the selection as it is now. */
  const sync = () => {
    const now = root.current && !composing.current && document.activeElement === root.current ? selectionIn(root.current) : null;
    if (now) setRange(now);
    return range.current;
  };
  /** The browser would begin at the start of the text. */
  const resume = () => root.current && selectIn(root.current, range.current);
  const actions = { change, insert, setRange, sync, resume, undo: () => step("past", "future"), redo: () => step("future", "past") };
  const live = useRef(actions);
  useLayoutEffect(() => void (live.current = actions));

  useEffect(() => {
    const field = root.current;
    if (!field) return;
    const beforeInput = (e: InputEvent) => {
      if (e.isComposing || e.inputType === "insertCompositionText") return;
      e.preventDefault();
      const [target] = e.getTargetRanges();
      const own = selectionIn(field) ?? range.current;
      const at = target ? { start: placeIn(field, target.startContainer, target.startOffset), end: placeIn(field, target.endContainer, target.endOffset) } : own;
      const { insert, undo, redo } = live.current;
      if (e.inputType === "historyUndo") undo();
      else if (e.inputType === "historyRedo") redo();
      else if (e.inputType === "insertParagraph" || e.inputType === "insertLineBreak") insert(at, "\n");
      else if (e.inputType.startsWith("insert")) insert(at, e.data ?? e.dataTransfer?.getData("text/plain") ?? "", e.inputType === "insertText");
      else if (e.inputType.startsWith("delete") && at.end > at.start) insert(at, "", true);
    };
    const input = () => {
      if (!composing.current) return;
      const text = readField(field);
      live.current.change(true, selectionIn(field) ?? range.current, (n) => withText(n, text));
    };
    const start = () => {
      composing.current = true;
      conversion.current = "new";
    };
    const end = () => {
      const text = readField(field);
      const at = selectionIn(field) ?? range.current;
      composing.current = false;
      live.current.change(true, at, (n) => withText(n, text));
      renderText(field, latest.current, layoutText(latest.current).indents);
      selectIn(field, at);
    };
    const select = () => {
      const now = composing.current ? null : selectionIn(field);
      if (now && document.activeElement === field) live.current.setRange(now);
    };
    field.addEventListener("beforeinput", beforeInput);
    field.addEventListener("input", input);
    field.addEventListener("compositionstart", start);
    field.addEventListener("compositionend", end);
    document.addEventListener("selectionchange", select);
    return () => {
      field.removeEventListener("beforeinput", beforeInput);
      field.removeEventListener("input", input);
      field.removeEventListener("compositionstart", start);
      field.removeEventListener("compositionend", end);
      document.removeEventListener("selectionchange", select);
    };
  }, [root]);
  return actions;
}

/** The place of the text is relative to the frame, which is the text itself or its table. */
function TextField({ controller, editing, frame, node }: { controller: CanvasController; editing: NonNullable<EditorState["editing"]>; frame: SceneNode; node: TextNode }) {
  const t = useT();
  const layer = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLDivElement>(null);
  const typing = useTyping(node, frame.id, field);
  const { style } = node;
  const { background, outline } = style;
  const height = style.fontSize * style.lineHeight;
  // Slanted letters lean out of the box. The field would cut them off at its edge.
  const lean = style.italic ? style.fontSize * 0.25 : 0;
  const letters: CSSProperties = {
    fontFamily: cssFontFamily(style),
    fontSize: style.fontSize,
    fontWeight: style.fontWeight,
    fontStyle: style.italic ? "italic" : "normal",
    lineHeight: `${height}px`,
    letterSpacing: style.letterSpacing,
    color: style.color,
    ...(outline && { WebkitTextStroke: `${outline.width * 2}px ${outline.color}`, paintOrder: "stroke fill" }),
  };

  useEffect(
    () =>
      controller.onViewport((v) => {
        if (layer.current) layer.current.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.zoom})`;
      }),
    [controller],
  );
  useEffect(() => {
    // Wait for the pointer event that opened the editor to finish moving the focus.
    const frame = requestAnimationFrame(() => {
      field.current?.focus({ preventScroll: true });
      if (field.current) document.getSelection()?.selectAllChildren(field.current);
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  useEffect(() => {
    // While a tool has the focus, the field does not notice that the user goes on somewhere else.
    const leave = (e: PointerEvent) => {
      if (e.target instanceof Node && !field.current?.contains(e.target) && !isTool(e.target) && editorStore.getState().editing === editing) finishTextEditing();
    };
    window.addEventListener("pointerdown", leave, { capture: true });
    return () => window.removeEventListener("pointerdown", leave, { capture: true });
  }, [editing]);

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      <div ref={layer} className="absolute top-0 left-0 origin-top-left">
        <div className="absolute" style={{ left: frame.x, top: frame.y, width: frame.width, height: frame.height, transform: `rotate(${frame.rotation}deg)`, opacity: frame.opacity }}>
        <div className="absolute" style={{ left: node.x, top: node.y, width: node.width, height: node.height }}>
        {background && textBackdrop(node).map(({ x, y, width, height }, i) => (
          <div key={i} className="absolute" style={{ left: x, top: y, width, height, borderRadius: background.radius, background: background.color, opacity: background.opacity }} />
        ))}
        {/* The browser would also underline the spaces at the end of a line. */}
        {underlines(node).map(({ x, y, width, height: thickness, color }, i) => (
          <div key={i} data-underline className="absolute" style={{ left: x, top: y, width, height: thickness, background: color, ...(outline && { boxShadow: `0 0 0 ${outline.width}px ${outline.color}` }) }} />
        ))}
        {style.list !== "none" && measureLines(node).map(({ marker }, i) => marker && (
          <span key={i} aria-hidden className="absolute whitespace-pre" style={{ ...letters, left: marker.x, top: i * height }}>{marker.text}</span>
        ))}
        <div
          ref={field}
          role="textbox"
          aria-multiline
          tabIndex={0}
          contentEditable
          suppressContentEditableWarning
          aria-label={t("text")}
          spellCheck={false}
          className="pointer-events-auto absolute top-0 overflow-hidden outline-none select-text"
          style={{
            left: -lean,
            width: node.width + lean * 2,
            height: node.height,
            paddingLeft: lean,
            paddingRight: lean,
            ...letters,
            caretColor: "#8068F5",
            textAlign: style.align,
            whiteSpace: "pre-wrap",
            lineBreak: "strict",
            overflowWrap: "anywhere",
          }}
          onFocus={typing.resume}
          onCopy={(e) => {
            const { start, end } = typing.sync();
            e.preventDefault();
            if (end > start) e.clipboardData.setData("text/plain", node.text.slice(start, end));
          }}
          onCut={(e) => {
            const { start, end } = typing.sync();
            e.preventDefault();
            if (end <= start) return;
            e.clipboardData.setData("text/plain", node.text.slice(start, end));
            typing.insert({ start, end }, "");
          }}
          onPaste={(e) => {
            e.preventDefault();
            const table = editing.cell && readTable(e.clipboardData);
            if (table) pasteCells(table);
            else typing.insert(typing.sync(), e.clipboardData.getData("text/plain"));
          }}
          onBlur={(e) => {
            if (isTool(e.relatedTarget)) return;
            // Not when the next cell has already taken over.
            if (editorStore.getState().editing === editing) finishTextEditing();
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Tab" && editing.cell) {
              e.preventDefault();
              e.stopPropagation();
              editNextCell(e.shiftKey ? -1 : 1);
              return;
            }
            const { start, end } = typing.sync();
            const listed = !editing.cell && style.list !== "none";
            if (e.key === "Tab" && listed) {
              e.preventDefault();
              e.stopPropagation();
              shiftList(e.shiftKey ? -1 : 1);
              return;
            }
            // At the start of a line, it first moves the line out again.
            if (e.key === "Backspace" && listed && start === end && (start === 0 || node.text[start - 1] === "\n") && (node.levels[node.text.slice(0, start).split("\n").length - 1] ?? 0) > 0) {
              e.preventDefault();
              shiftList(-1);
              return;
            }
            // The browser knows nothing of the steps, because it did not make the changes.
            if (e.ctrlKey && !e.altKey && ["z", "y"].includes(e.key.toLowerCase())) {
              e.preventDefault();
              e.stopPropagation();
              if (e.key.toLowerCase() === "y" || e.shiftKey) typing.redo();
              else typing.undo();
              return;
            }
            if (e.key === "Escape" || (e.key === "Enter" && e.ctrlKey)) {
              e.preventDefault();
              e.stopPropagation();
              finishTextEditing();
            }
          }}
        />
        </div>
        </div>
      </div>
    </div>
  );
}
