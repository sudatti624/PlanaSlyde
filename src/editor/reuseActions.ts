/** Automatic layout, components and masters, as the user works with them. */
import { cloneSlide, updateNodes, updateSlide } from "@/engine/commands";
import * as components from "@/engine/components";
import { createSlide, createText } from "@/engine/factory";
import type { Point } from "@/engine/geometry";
import { groupNodes, selectionUnits } from "@/engine/groups";
import { addMaster, applyMaster, isMaster, removeMaster } from "@/engine/masters";
import { LIMITS, type PlanaDocument, type SceneNode, type Stack } from "@/engine/model";
import { suggestStack, withStack } from "@/engine/stack";
import { addNodes, fitText, refitWhenFontsReady } from "./actions";
import { applyChange, currentDocument, documentStore } from "./documentStore";
import { currentSlide, editorStore, select, selectedNodes, showSlide } from "./editorStore";
import { t } from "./settings";

const slideId = () => editorStore.getState().slideId ?? "";
const document = () => currentDocument(documentStore.getState());
const selection = () => editorStore.getState().selection;

/** Fits texts on every slide that a change has reached. */
export function fitChanged(before: PlanaDocument, after: PlanaDocument): PlanaDocument {
  return Object.keys(after.slides).reduce((doc, id) => {
    const old = new Set(before.slides[id]?.nodes);
    const changed = after.slides[id]?.nodes.filter((n) => !old.has(n)).map((n) => n.id) ?? [];
    return changed.length === 0 ? doc : updateNodes(doc, id, changed, fitText);
  }, after);
}

// Automatic layout

/** The group that the selection stands for, when it is one. */
export function selectedGroup(nodes: readonly SceneNode[], ids: readonly string[]): string | null {
  const units = selectionUnits(nodes, ids);
  return units.length === 1 ? (units[0]?.group ?? null) : null;
}

/** Several objects become a group first. Without a change, a fitting layout is chosen. */
export function changeStack(change: Partial<Stack> | null, mergeKey: string | null = null): void {
  const ids = selection();
  applyChange(change ? "stack" : "stackOff", (doc) => {
    const grouped = selectedGroup(doc.slides[slideId()]?.nodes ?? [], ids) === null ? groupNodes(doc, slideId(), ids) : doc;
    const slide = grouped.slides[slideId()];
    const group = slide && selectedGroup(slide.nodes, ids);
    if (!slide || !group) return doc;
    const stack = slide.stacks.find((s) => s.group === group);
    if (!change) return stack ? updateSlide(grouped, slide.id, (s) => withStack(s, group, null)) : doc;
    return updateSlide(grouped, slide.id, (s) => withStack(s, group, { ...(stack ?? suggestStack(s.nodes, group)), ...change }));
  }, mergeKey && `${mergeKey}:${ids.join()}`);
  select(ids);
}

export function toggleStack(): void {
  const slide = currentSlide();
  if (!slide) return;
  const group = selectedGroup(slide.nodes, selection());
  if (group === null && selectionUnits(slide.nodes, selection()).length < 2) return;
  changeStack(slide.stacks.some((s) => s.group === group) ? null : {});
}

// Components

export function createComponent(): void {
  const doc = document();
  const [first] = selectedNodes();
  if (!doc || !first || Object.keys(doc.components).length >= LIMITS.components) return;
  const names = new Set(Object.values(doc.components).map((c) => c.name));
  let number = names.size + 1;
  while (names.has(`${t("component")} ${number}`)) number++;
  const ids = selection();
  applyChange("makeComponent", (d) => {
    const grouped = selectionUnits(d.slides[slideId()]?.nodes ?? [], ids).length > 1 ? groupNodes(d, slideId(), ids) : d;
    return components.createComponent(grouped, slideId(), ids, `${t("component")} ${number}`);
  });
  select(ids);
}

export function insertComponent(id: string, at?: Point): void {
  const doc = document();
  const component = doc?.components[id];
  if (!doc || !component) return;
  const { nodes, stacks } = components.placeComponent(component, at ?? { x: doc.slideSize.width / 2, y: doc.slideSize.height / 2 });
  addNodes(nodes.map(fitText), "hAdd", [], stacks);
}

const change = (label: Parameters<typeof applyChange>[0], run: (doc: PlanaDocument, slide: string, ids: readonly string[]) => PlanaDocument) => {
  applyChange(label, (doc) => {
    const next = run(doc, slideId(), selection());
    return next === doc ? doc : fitChanged(doc, next);
  });
  void refitWhenFontsReady(currentSlide()?.nodes ?? []);
};
export const updateComponent = () => change("updateComponent", components.updateComponent);
export const resetInstance = () => change("resetInstance", components.resetInstance);
export const detachInstance = () => change("detachInstance", components.detachInstance);
export const renameComponent = (id: string, name: string) => applyChange("hRename", (doc) => components.renameComponent(doc, id, name.trim().slice(0, 200)));
export const deleteComponent = (id: string) => applyChange("delete", (doc) => components.removeComponent(doc, id));

// Masters

const masterName = (doc: PlanaDocument) => `${t("master")} ${doc.masters.length + 1}`;

/** Starts with the look of the current slide and a page number, which almost every master has. */
export function createMaster(): void {
  let id = "";
  applyChange("newMaster", (doc) => {
    if (doc.masters.length >= LIMITS.masters) return doc;
    const source = doc.slides[slideId()];
    const { width, height } = doc.slideSize;
    const number = createText(t("pageNumber"), "{page}", { x: width * 0.85, y: height * 0.92, width: width * 0.12, height: 40 });
    number.style = { ...number.style, fontSize: Math.round(height * 0.026), align: "right" };
    const master = { ...createSlide(masterName(doc)), ...(source && { background: source.background, pattern: source.pattern }), nodes: [fitText(number)] };
    id = master.id;
    return addMaster(doc, master);
  });
  if (id) showSlide(id);
}

export const deleteMaster = (id: string) => {
  const doc = document();
  if (slideId() === id) showSlide(doc?.slideOrder[0] ?? "");
  applyChange("delete", (d) => removeMaster(d, id));
};
export function duplicateMaster(id: string): void {
  applyChange("duplicate", (doc) => {
    const source = doc.slides[id];
    return source && doc.masters.length < LIMITS.masters ? addMaster(doc, cloneSlide(source, source.name + t("copySuffix"))) : doc;
  });
}
export const chooseMaster = (masterId: string | null, background?: boolean) => applyChange("master", (doc) => applyMaster(doc, [slideId()], masterId, background));
export const applyMasterEverywhere = (masterId: string) => applyChange("master", (doc) => applyMaster(doc, doc.slideOrder, masterId));

/** The selected objects appear on every slide that has the same master, or gets a new one. */
export function moveToMaster(): void {
  const ids = selection();
  applyChange("moveToMaster", (doc) => {
    const slide = doc.slides[slideId()];
    if (!slide || isMaster(doc, slide.id)) return doc;
    let next = doc;
    let { masterId } = slide;
    if (masterId === null) {
      if (doc.masters.length >= LIMITS.masters) return doc;
      const master = { ...createSlide(masterName(doc)), background: slide.background, pattern: slide.pattern };
      masterId = master.id;
      // Slides with a look of their own keep it.
      next = applyMaster(addMaster(doc, master), doc.slideOrder.filter((id) => doc.slides[id]?.masterId === null), masterId, false);
    }
    const target = masterId;
    const picked = slide.nodes.filter((n) => ids.includes(n.id));
    const groups = new Set(picked.flatMap((n) => n.groups));
    next = updateSlide(next, target, (s) => ({ ...s, nodes: [...s.nodes, ...picked], stacks: [...s.stacks, ...slide.stacks.filter((x) => groups.has(x.group))] }));
    return updateSlide(next, slide.id, (s) => ({ ...s, nodes: s.nodes.filter((n) => !ids.includes(n.id)), animations: s.animations.filter((a) => !ids.includes(a.nodeId)) }));
  });
}

/** For the texts of a master. */
export function addField(field: "page" | "pages" | "title"): void {
  const doc = document();
  if (!doc) return;
  const { width, height } = doc.slideSize;
  const node = createText(t(field === "title" ? "titleField" : field === "page" ? "pageNumber" : "pageCount"), field === "title" ? "{title}" : field === "page" ? "{page}" : "{page} / {pages}", { x: width * 0.35, y: height * 0.9, width: width * 0.3, height: 40 });
  addNodes([fitText({ ...node, style: { ...node.style, fontSize: Math.round(height * 0.026), align: "center" } })]);
}

