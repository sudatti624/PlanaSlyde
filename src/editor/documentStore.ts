import { createStore } from "zustand/vanilla";
import { commit, createHistory, redo, seal, undo, type History } from "@/engine/history";
import type { PlanaDocument } from "@/engine/model";
import type { MessageKey } from "@/i18n/messages";

export interface DocumentState {
  history: History<PlanaDocument> | null;
  /** Uncommitted state while dragging or typing. */
  preview: PlanaDocument | null;
  /** The state on disk. Null for projects that were never saved. */
  saved: PlanaDocument | null;
  path: string | null;
  saving: boolean;
}

const EMPTY: DocumentState = { history: null, preview: null, saved: null, path: null, saving: false };

export const documentStore = createStore<DocumentState>()(() => EMPTY);

export const currentDocument = (s: DocumentState): PlanaDocument | null => s.preview ?? s.history?.present ?? null;
export const hasUnsavedChanges = (s: DocumentState) => s.history !== null && s.history.present !== s.saved;

export const loadDocument = (doc: PlanaDocument, path: string | null) =>
  documentStore.setState({ history: createHistory(doc), preview: null, saved: doc, path, saving: false });

export const closeDocument = () => documentStore.setState(EMPTY);

type Change = (doc: PlanaDocument) => PlanaDocument;

/** Applies a change as one undoable step. Steps with the same merge key are combined. */
export function applyChange(label: MessageKey, change: Change, mergeKey: string | null = null): void {
  documentStore.setState((s) => {
    const doc = currentDocument(s);
    if (!s.history || !doc) return s;
    return { history: commit(s.history, label, change(doc), mergeKey), preview: null };
  });
}

/** Shows a change relative to the last committed state without recording it. */
export const previewChange = (change: Change) =>
  documentStore.setState((s) => (s.history ? { preview: change(s.history.present) } : s));

export const commitPreview = (label: MessageKey) => applyChange(label, (doc) => doc);
export const discardPreview = () => documentStore.setState({ preview: null });
export const sealHistory = () => documentStore.setState((s) => (s.history ? { history: seal(s.history) } : s));

/** Corrects derived values, such as text heights, without creating a step. */
export function amendDocument(change: Change): void {
  documentStore.setState((s) => {
    if (!s.history || s.preview) return s;
    const present = change(s.history.present);
    if (present === s.history.present) return s;
    return { history: { ...s.history, present }, saved: s.saved === s.history.present ? present : s.saved };
  });
}

export const undoChange = () => documentStore.setState((s) => (s.history ? { history: undo(s.history), preview: null } : s));
export const redoChange = () => documentStore.setState((s) => (s.history ? { history: redo(s.history), preview: null } : s));
