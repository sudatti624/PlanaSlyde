import { createStore } from "zustand/vanilla";
import type { SceneNode, ShapeKind, Slide } from "@/engine/model";
import type { MessageKey } from "@/i18n/messages";
import type { RecoverySnapshot } from "@/platform";
import { currentDocument, documentStore } from "./documentStore";

export type Tool = "select" | "hand" | "text" | ShapeKind;

export interface Notice { id: number; title: MessageKey; detail: MessageKey }

export interface EditorState {
  screen: "home" | "editor";
  slideId: string | null;
  selection: readonly string[];
  tool: Tool;
  /** Text node edited in the HTML overlay. */
  editing: { nodeId: string; isNew: boolean } | null;
  zoom: number;
  notices: readonly Notice[];
  /** Resolves the pending "unsaved changes" question. */
  confirm: ((answer: "save" | "discard" | "cancel") => void) | null;
  /** Unsaved work found at startup that the user has not decided on yet. */
  recovery: RecoverySnapshot | null;
}

export const editorStore = createStore<EditorState>()(() => ({
  screen: "home",
  slideId: null,
  selection: [],
  tool: "select",
  editing: null,
  zoom: 1,
  notices: [],
  confirm: null,
  recovery: null,
}));

const NONE: readonly string[] = [];

// Undo or deleting a slide can remove what is currently shown or selected.
documentStore.subscribe((s) => {
  const doc = currentDocument(s);
  const { slideId, selection } = editorStore.getState();
  if (!doc) return;
  const slide = slideId ? doc.slides[slideId] : undefined;
  if (!slide) {
    editorStore.setState({ slideId: doc.slideOrder[0] ?? null, selection: NONE, editing: null });
    return;
  }
  const ids = new Set(slide.nodes.map((n) => n.id));
  if (selection.some((id) => !ids.has(id))) editorStore.setState({ selection: selection.filter((id) => ids.has(id)) });
});

export const select = (ids: readonly string[]) => editorStore.setState({ selection: ids });
export const showSlide = (slideId: string) =>
  editorStore.setState((s) => (s.slideId === slideId ? s : { slideId, selection: NONE, editing: null }));

export function currentSlide(): Slide | null {
  const doc = currentDocument(documentStore.getState());
  const { slideId } = editorStore.getState();
  return (doc && slideId && doc.slides[slideId]) || null;
}

export function selectedNodes(): SceneNode[] {
  const { selection } = editorStore.getState();
  return currentSlide()?.nodes.filter((n) => selection.includes(n.id)) ?? [];
}

let noticeId = 0;
export const dismissNotice = (id: number) => editorStore.setState((s) => ({ notices: s.notices.filter((n) => n.id !== id) }));
export function notify(title: MessageKey, detail: MessageKey): void {
  const id = ++noticeId;
  editorStore.setState((s) => ({ notices: [...s.notices.slice(-2), { id, title, detail }] }));
}
