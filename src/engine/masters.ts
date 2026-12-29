/**
 * Slide masters are slides that never play themselves. Their objects lie below
 * those of the slides that use them. Whoever shows a slide shows the composed one.
 */
import { updateSlide } from "./commands";
import { editText } from "./richText";
import type { PlanaDocument, SceneNode, Slide } from "./model";

/** Words in the texts of a master that every slide fills in for itself. */
export const MASTER_FIELDS = ["page", "pages", "title"] as const;
type Field = (typeof MASTER_FIELDS)[number];

const FIELD = /\{(page|pages|title)\}/g;

function fill(node: SceneNode, values: Record<Field, string>): SceneNode {
  if (node.type !== "text" || !node.text.includes("{")) return node;
  // From the end, so that the places of the others stay right.
  return [...node.text.matchAll(FIELD)].reverse().reduce((n, m) => editText(n, m.index, m.index + m[0].length, values[m[1] as Field]), node);
}

const composed = new WeakMap<Slide, { master: Slide; key: string; result: Slide }>();

/** A slide as the audience sees it. The same slide gives the same object, as long as nothing has changed. */
export function composeSlide(doc: PlanaDocument, slide: Slide): Slide {
  const master = slide.masterId === null ? undefined : doc.slides[slide.masterId];
  if (!master) return slide;
  const values = { page: String(doc.slideOrder.indexOf(slide.id) + 1), pages: String(doc.slideOrder.length), title: doc.title };
  const key = Object.values(values).join("\n");
  const known = composed.get(slide);
  if (known?.master === master && known.key === key) return known.result;
  const result: Slide = {
    ...slide,
    ...(slide.masterBackground && { background: master.background, pattern: master.pattern }),
    nodes: [...master.nodes.map((n) => fill(n, values)), ...slide.nodes],
  };
  composed.set(slide, { master, key, result });
  return result;
}

const documents = new WeakMap<PlanaDocument, PlanaDocument>();

/** The whole presentation as the audience sees it. */
export function composeDocument(doc: PlanaDocument): PlanaDocument {
  if (doc.masters.length === 0) return doc;
  const known = documents.get(doc);
  if (known) return known;
  const slides = Object.fromEntries(doc.slideOrder.flatMap((id) => {
    const slide = doc.slides[id];
    return slide ? [[id, composeSlide(doc, slide)]] : [];
  }));
  // A master can still be shown by itself.
  const result: PlanaDocument = { ...doc, masters: [], slides: { ...doc.slides, ...slides } };
  documents.set(doc, result);
  return result;
}

export const isMaster = (doc: PlanaDocument | null | undefined, slideId: string | null | undefined): boolean =>
  doc !== null && doc !== undefined && typeof slideId === "string" && doc.masters.includes(slideId);

export const addMaster = (doc: PlanaDocument, master: Slide): PlanaDocument =>
  ({ ...doc, masters: [...doc.masters, master.id], slides: { ...doc.slides, [master.id]: { ...master, masterId: null, masterBackground: false, animations: [], notes: "" } } });

/** The slides that used it keep what is on themselves. */
export function removeMaster(doc: PlanaDocument, masterId: string): PlanaDocument {
  if (!doc.masters.includes(masterId)) return doc;
  const slides = Object.fromEntries(Object.entries(doc.slides).flatMap(([id, s]) =>
    id === masterId ? [] : [[id, s.masterId === masterId ? { ...s, masterId: null, masterBackground: false } : s]]));
  return { ...doc, masters: doc.masters.filter((id) => id !== masterId), slides };
}

export const applyMaster = (doc: PlanaDocument, slideIds: readonly string[], masterId: string | null, background = masterId !== null): PlanaDocument =>
  slideIds.reduce((d, id) => (isMaster(d, id) || (masterId !== null && !isMaster(d, masterId)) ? d : updateSlide(d, id, (s) =>
    s.masterId === masterId && s.masterBackground === background ? s : { ...s, masterId, masterBackground: background })), doc);
