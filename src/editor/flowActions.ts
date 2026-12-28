/** User actions on the flow canvas. */
import { addSlideAt, removeSlide } from "@/engine/commands";
import { createSlide } from "@/engine/factory";
import * as flow from "@/engine/flow";
import type { Point } from "@/engine/geometry";
import type { Flow, PlanaDocument, Transition } from "@/engine/model";
import type { MessageKey } from "@/i18n/messages";
import { applyChange, currentDocument, documentStore } from "./documentStore";
import { editorStore, selectEdge, selectSlides } from "./editorStore";
import { t } from "./settings";

const changeFlow = (label: MessageKey, change: (f: Flow, doc: PlanaDocument) => Flow, mergeKey: string | null = null) =>
  applyChange(label, (doc) => {
    const next = change(doc.flow, doc);
    return next === doc.flow ? doc : { ...doc, flow: next };
  }, mergeKey);

export function connectSlides(from: string, to: string): void {
  changeFlow("hConnect", (f) => flow.connect(f, from, to));
  const edge = currentDocument(documentStore.getState())?.flow.edges.find((e) => e.from === from && e.to === to);
  if (edge) selectEdge(edge.id);
}

/** A new slide at `position`, the middle of its left side, connected to `from` when given. */
export function addSlideToFlow(position: Point, from: string | null): void {
  let id = "";
  applyChange("addSlide", (doc) => {
    const source = doc.slides[from ?? editorStore.getState().slideId ?? ""];
    const slide = { ...createSlide(`${t("slide")} ${doc.slideOrder.length + 1}`), ...(source && { background: source.background, pattern: source.pattern }) };
    id = slide.id;
    return addSlideAt(doc, slide, { x: position.x, y: position.y - doc.slideSize.height / 2 }, from);
  });
  if (id) selectSlides([id]);
}

export function deleteFlowSelection(): void {
  const { edgeId, flowSelection } = editorStore.getState();
  if (edgeId) changeFlow("delete", (f) => flow.disconnect(f, edgeId));
  else applyChange("delete", (doc) => flowSelection.reduce(removeSlide, doc));
}

export const nudgeSlides = (dx: number, dy: number) => {
  const { flowSelection } = editorStore.getState();
  if (flowSelection.length > 0) changeFlow("hMove", (f) => flow.moveSlides(f, flowSelection, dx, dy), `flow-nudge:${flowSelection.join()}`);
};

export const selectAllSlides = () => selectSlides(currentDocument(documentStore.getState())?.slideOrder ?? []);
export const makeDefaultEdge = (id: string) => changeFlow("hConnect", (f) => flow.setDefaultEdge(f, id));
export const setStartSlide = (id: string) => changeFlow("hConnect", (f) => (f.startSlideId === id ? f : { ...f, startSlideId: id }));
export const setAllowLoop = (id: string, allowLoop: boolean) => changeFlow("hConnect", (f) => flow.updateEdge(f, id, { allowLoop }));
export const setFlowBackground = (background: string) => changeFlow("hStyle", (f) => ({ ...f, background }), "flow-background");
export const arrangeFlow = () => changeFlow("hAlign", (f, doc) => flow.arrange(f, doc.slideOrder, doc.slideSize));

export function updateTransition(id: string, change: Partial<Transition>, mergeKey: string | null = null): void {
  changeFlow("hTransition", (f) => {
    const edge = f.edges.find((e) => e.id === id);
    return edge ? flow.updateEdge(f, id, { transition: { ...edge.transition, ...change } }) : f;
  }, mergeKey && `${mergeKey}:${id}`);
}

export const applyTransitionToAll = (transition: Transition) =>
  changeFlow("hTransition", (f) => ({ ...f, edges: f.edges.map((e) => ({ ...e, transition })) }));
