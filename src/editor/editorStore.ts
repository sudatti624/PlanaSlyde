import { styleAt } from "@/engine/richText";
import { isMaster } from "@/engine/masters";
import { createStore } from "zustand/vanilla";
import type { Animation, FlowEdge, SceneNode, ShapeKind, Slide, TableNode, TextStyle, PathNode, SubPath } from "@/engine/model";
import type { PathAddress } from "@/engine/path";
import { chartTextStyle } from "@/engine/chart";
import { cellStyle, wholeCells, type CellAddress, type CellRange } from "@/engine/table";
import type { MessageKey } from "@/i18n/messages";
import type { RecoverySnapshot } from "@/platform";
import { currentDocument, documentStore } from "./documentStore";

export type Tool = "select" | "hand" | "text" | ShapeKind | "pen" | "pencil";

export interface Notice { id: number; title: MessageKey; detail: MessageKey; values?: Record<string, string> }

export type View = "slide" | "flow";
/** With `edgeId`, only that transition is played. */
export interface PresentingState { slideId: string; edgeId: string | null }

export interface ExportRequest { slides: "all" | "current"; detail: "standard" | "high"; format: "pdf" | "png" | "pptx" | "video"; videoFormat?: "mp4" | "webm" | "gif" }

export interface EditorState {
  screen: "home" | "editor";
  view: View;
  /** Slides selected on the flow canvas. Excludes `edgeId`. */
  flowSelection: readonly string[];
  edgeId: string | null;
  presenting: PresentingState | null;
  slideId: string | null;
  selection: readonly string[];
  /** The group the user has entered with a double click, from the outermost inwards. */
  scope: readonly string[];
  /** Animation shown in the motion panel. */
  animationId: string | null;
  tool: Tool;
  /** Text node edited in the HTML overlay. */
  editing: { nodeId: string; isNew: boolean; cell?: CellAddress } | null;
  /** What is selected in the text that is being edited. The tools for letters change only that. */
  textRange: { start: number; end: number } | null;
  /** Cells of the only selected table. Read it with `selectedCells`, which knows when it is out of date. */
  cells: { nodeId: string; from: CellAddress; to: CellAddress } | null;
  zoom: number;
  notices: readonly Notice[];
  /** A video or audio file on its way into the project. part: from 0 to 1, or null when it is not known. */
  importing: { name: string; part: number | null } | null;
  /** Resolves the pending "unsaved changes" question. */
  confirm: ((answer: "save" | "discard" | "cancel") => void) | null;
  /** Unsaved work found at startup that the user has not decided on yet. */
  recovery: RecoverySnapshot | null;
  exportOpen: boolean;
  /** What an AI application asked for. The dialog begins with it. */
  exportRequest: ExportRequest | null;
  exportJob: { state: "idle" | "running" | "done" | "failed"; done: number; total: number };
  /** The numbers of the selected chart are shown below the slide. */
  chartDataOpen: boolean;
  /** Choosing the part of the selected picture. */
  cropOpen: boolean;
  /** Moving the points of a path. at: the point whose handles are shown. Read it with `editedPath`. */
  pathEdit: { nodeId: string; at: PathAddress | null } | null;
  /** The path that is being drawn point by point, in slide coordinates. */
  pen: SubPath["points"] | null;
  iconsOpen: boolean;
  paletteOpen: boolean;
  versionsOpen: boolean;
  settingsOpen: "main" | "shortcuts" | null;
  copiedMotion: readonly Animation[];
}

export const editorStore = createStore<EditorState>()(() => ({
  screen: "home",
  view: "slide",
  flowSelection: [],
  edgeId: null,
  presenting: null,
  slideId: null,
  selection: [],
  scope: [],
  animationId: null,
  tool: "select",
  editing: null,
  textRange: null,
  cells: null,
  zoom: 1,
  notices: [],
  importing: null,
  confirm: null,
  recovery: null,
  exportOpen: false,
  exportRequest: null,
  exportJob: { state: "idle", done: 0, total: 0 },
  chartDataOpen: false,
  cropOpen: false,
  pathEdit: null,
  pen: null,
  iconsOpen: false,
  paletteOpen: false,
  versionsOpen: false,
  settingsOpen: null,
  copiedMotion: [],
}));

const NONE: readonly string[] = [];

// Undo or deleting a slide can remove what is currently shown or selected.
documentStore.subscribe((s) => {
  const doc = currentDocument(s);
  const { slideId, selection } = editorStore.getState();
  if (!doc) return;
  const { flowSelection, edgeId } = editorStore.getState();
  if (flowSelection.some((id) => !doc.slides[id])) editorStore.setState({ flowSelection: flowSelection.filter((id) => doc.slides[id]) });
  if (edgeId && !doc.flow.edges.some((e) => e.id === edgeId)) editorStore.setState({ edgeId: null });
  const slide = slideId ? doc.slides[slideId] : undefined;
  if (!slide) {
    editorStore.setState({ slideId: doc.slideOrder[0] ?? null, selection: NONE, animationId: null, editing: null });
    return;
  }
  const { animationId } = editorStore.getState();
  if (animationId && !slide.animations.some((a) => a.id === animationId)) editorStore.setState({ animationId: null });
  const ids = new Set(slide.nodes.map((n) => n.id));
  if (selection.some((id) => !ids.has(id))) editorStore.setState({ selection: selection.filter((id) => ids.has(id)) });
});

export const select = (ids: readonly string[], scope: readonly string[] = NONE) =>
  editorStore.setState((s) => {
    const nodeId = currentSlide()?.animations.find((a) => a.id === s.animationId)?.nodeId;
    return { selection: ids, scope, cells: null, animationId: nodeId && ids.length === 1 && ids[0] === nodeId ? s.animationId : null };
  });
export const selectAnimation = (animation: Animation | null) => editorStore.setState(animation ? { animationId: animation.id, selection: [animation.nodeId] } : { animationId: null });
export const showSlide = (slideId: string) =>
  editorStore.setState((s) => ({ flowSelection: [slideId], edgeId: null, ...(s.slideId !== slideId && { slideId, selection: NONE, animationId: null, editing: null }) }));

/** The last slide of the selection becomes the current one. */
export const selectSlides = (ids: readonly string[]) =>
  editorStore.setState((s) => ({ flowSelection: ids, edgeId: null, slideId: ids.at(-1) ?? s.slideId, selection: NONE, animationId: null, editing: null }));
export const selectEdge = (edgeId: string) => editorStore.setState({ edgeId, flowSelection: NONE });

/** Masters have no place in the flow. */
function playedSlide(slideId: string | null): string | null {
  const doc = currentDocument(documentStore.getState());
  return isMaster(doc, slideId) ? (doc?.slideOrder[0] ?? null) : slideId;
}

export const setView = (view: View) =>
  editorStore.setState((s) => (s.view === view ? s : { view, slideId: playedSlide(s.slideId), selection: NONE, animationId: null, editing: null, tool: "select", edgeId: null, flowSelection: [playedSlide(s.slideId) ?? []].flat() }));

/** Starts at a slide, or at the beginning. */
export function present(slideId?: string | null): void {
  const doc = currentDocument(documentStore.getState());
  const start = (isMaster(doc, slideId) ? null : slideId) ?? doc?.flow.startSlideId ?? doc?.slideOrder[0];
  if (start) editorStore.setState({ presenting: { slideId: start, edgeId: null } });
}
export const previewEdge = (edge: FlowEdge) => editorStore.setState({ presenting: { slideId: edge.from, edgeId: edge.id } });

export function currentSlide(): Slide | null {
  const doc = currentDocument(documentStore.getState());
  const { slideId } = editorStore.getState();
  return (doc && slideId && doc.slides[slideId]) || null;
}

/** The path whose points are edited. Selecting something else ends it. */
export function editedPath(): { node: PathNode; at: PathAddress | null } | null {
  const { pathEdit, selection } = editorStore.getState();
  if (!pathEdit || selection.length !== 1 || selection[0] !== pathEdit.nodeId) return null;
  const node = selectedNodes()[0];
  if (node?.type !== "path" || node.locked) return null;
  const { at } = pathEdit;
  return { node, at: at && node.paths[at.path]?.points[at.point] ? at : null };
}

export function selectedNodes(): SceneNode[] {
  const { selection } = editorStore.getState();
  return currentSlide()?.nodes.filter((n) => selection.includes(n.id)) ?? [];
}

/** The selected table, when nothing else is selected. */
export function selectedTable(): TableNode | null {
  const [node, ...others] = selectedNodes();
  return node?.type === "table" && others.length === 0 ? node : null;
}

type CellState = Pick<EditorState, "cells" | "selection">;
export const cellsIn = (t: TableNode, { cells, selection }: CellState): CellRange | null =>
  (cells?.nodeId === t.id && selection.length === 1 && selection[0] === t.id ? wholeCells(t, cells.from, cells.to) : null);

/** What the tools for text show: the style of the text, of the first selected cell, or of the table. */
export function textStyleOf(node: SceneNode, state: CellState): TextStyle | null {
  if (node.type === "text") {
    const { editing, textRange } = editorStore.getState();
    return editing?.nodeId === node.id && textRange && textRange.end > textRange.start ? styleAt(node, textRange.start) : node.style;
  }
  if (node.type === "chart") return chartTextStyle(node.style);
  if (node.type !== "table") return null;
  const range = cellsIn(node, state);
  return range ? cellStyle(node, { row: range.top, column: range.left }) : node.style;
}

export function selectCells(nodeId: string, from: CellAddress, to: CellAddress = from): void {
  if (editorStore.getState().selection.join() !== nodeId) select([nodeId]);
  editorStore.setState({ cells: { nodeId, from, to } });
}

let noticeId = 0;
export const dismissNotice = (id: number) => editorStore.setState((s) => ({ notices: s.notices.filter((n) => n.id !== id) }));
export function notify(title: MessageKey, detail: MessageKey, values?: Record<string, string>): void {
  const id = ++noticeId;
  editorStore.setState((s) => ({ notices: [...s.notices.slice(-2), { id, title, detail, ...(values && { values }) }] }));
}
