import { useMemo } from "react";
import { useStore } from "zustand";
import { useShallow } from "zustand/react/shallow";
import type { PlanaDocument, SceneNode, Slide } from "@/engine/model";
import { currentDocument, documentStore, type DocumentState } from "@/editor/documentStore";
import { editorStore, type EditorState } from "@/editor/editorStore";
import { settingsStore, type Settings } from "@/editor/settings";
import { translate, type MessageKey } from "@/i18n/messages";

export const useSettings = <T>(selector: (s: Settings) => T): T => useStore(settingsStore, selector);
export const useEditor = <T>(selector: (s: EditorState) => T): T => useStore(editorStore, selector);
export const useDocumentState = <T>(selector: (s: DocumentState) => T): T => useStore(documentStore, selector);
export const useDocument = (): PlanaDocument | null => useDocumentState(currentDocument);

export function useSlide(): Slide | null {
  const id = useEditor((s) => s.slideId);
  return useDocumentState((s) => (id && currentDocument(s)?.slides[id]) || null);
}

const NO_NODES: SceneNode[] = [];
export function useSelectedNodes(): SceneNode[] {
  const slide = useSlide();
  const selection = useEditor(useShallow((s) => s.selection));
  return useMemo(() => (slide && selection.length > 0 ? slide.nodes.filter((n) => selection.includes(n.id)) : NO_NODES), [slide, selection]);
}

export function useT() {
  const language = useSettings((s) => s.language);
  return useMemo(() => (key: MessageKey, values?: Record<string, string | number>) => translate(language, key, values), [language]);
}
