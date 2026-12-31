/** Upgrades files of older schema versions step by step, before they are validated. */
import { SCHEMA_VERSION, DEFAULT_PATTERN, DEFAULT_TRANSITION } from "./model";

export class NewerSchemaError extends Error {
  override name = "NewerSchemaError";
}

type Json = Record<string, unknown>;
export interface RawDocument { meta: Json; flow: Json; slides: Map<string, Json> }

const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

/** Index n upgrades version n + 1 to n + 2. */
const STEPS: ((doc: RawDocument) => void)[] = [
  // 2: transitions, intended loops and the colour of the flow canvas.
  ({ flow }) => {
    flow.background = "#EDE8FB";
    if (Array.isArray(flow.edges))
      flow.edges = flow.edges.map((e: unknown) => (isObject(e) ? { ...e, allowLoop: false, transition: DEFAULT_TRANSITION } : e));
  },
  // 3: animations.
  ({ slides }) => {
    for (const slide of slides.values()) slide.animations = [];
  },
  // 4: groups, speaker notes and patterns.
  ({ slides }) => {
    for (const slide of slides.values()) {
      slide.notes = "";
      slide.pattern = DEFAULT_PATTERN;
      if (Array.isArray(slide.nodes)) slide.nodes = slide.nodes.map((n: unknown) => (isObject(n) ? { ...n, groups: [] } : n));
    }
  },
  // 5: installed fonts. Older files name only the one of the app.
  () => undefined,
  // 6: shadows, and backgrounds and outlines of text.
  ({ slides }) => {
    for (const slide of slides.values())
      if (Array.isArray(slide.nodes))
        slide.nodes = slide.nodes.map((n: unknown) =>
          isObject(n) ? { ...n, shadow: null, ...(isObject(n.style) && { style: { ...n.style, background: null, outline: null } }) } : n);
  },
  // 7: italics, underlines and lists.
  ({ slides }) => {
    for (const slide of slides.values())
      if (Array.isArray(slide.nodes))
        slide.nodes = slide.nodes.map((n: unknown) =>
          isObject(n) && isObject(n.style) ? { ...n, style: { ...n.style, italic: false, underline: false, list: "none" } } : n);
  },
  // 8: tables. Older files have none.
  () => undefined,
  // 9: charts. Older files have none.
  () => undefined,
  // 10: video and audio. Older files have none.
  () => undefined,
  // 11: blur, blend modes and crops.
  ({ slides }) => {
    for (const slide of slides.values())
      if (Array.isArray(slide.nodes))
        slide.nodes = slide.nodes.map((n: unknown) =>
          isObject(n) ? { ...n, blur: null, blend: "normal", ...((n.type === "image" || n.type === "video") && { crop: null }) } : n);
  },
  // 12: free outlines. Older files have none.
  () => undefined,
  // 13: automatic layout, components and masters.
  ({ meta, slides }) => {
    Object.assign(meta, { masters: [], components: {} });
    for (const slide of slides.values()) {
      Object.assign(slide, { stacks: [], masterId: null, masterBackground: false });
      if (Array.isArray(slide.nodes)) slide.nodes = slide.nodes.map((n: unknown) => (isObject(n) ? { ...n, part: null } : n));
    }
  },
  // 14: parts of texts, colors and curves in animations.
  ({ slides }) => {
    for (const slide of slides.values())
      if (Array.isArray(slide.animations))
        slide.animations = slide.animations.map((a: unknown) => (isObject(a) ? { ...a, unit: "object", stagger: 0.15, color: "#8068F5" } : a));
  },
  // 15: links and buttons.
  ({ meta, slides }) => {
    const add = (owner: unknown) => {
      if (isObject(owner) && Array.isArray(owner.nodes)) owner.nodes = owner.nodes.map((n: unknown) => (isObject(n) ? { ...n, action: null } : n));
    };
    for (const slide of slides.values()) add(slide);
    if (isObject(meta.components)) Object.values(meta.components).forEach(add);
  },
  // 16: the look of single letters, and lists with levels.
  ({ meta, slides }) => {
    const add = (owner: unknown) => {
      if (isObject(owner) && Array.isArray(owner.nodes)) owner.nodes = owner.nodes.map((n: unknown) => (isObject(n) && n.type === "text" ? { ...n, spans: [], levels: [] } : n));
    };
    for (const slide of slides.values()) add(slide);
    if (isObject(meta.components)) Object.values(meta.components).forEach(add);
  },
];

export function migrate(doc: RawDocument): RawDocument {
  const version = doc.meta.schemaVersion;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) return doc;
  if (version > SCHEMA_VERSION) throw new NewerSchemaError(`Schema version ${version}`);
  for (let v = version; v < SCHEMA_VERSION; v++) STEPS[v - 1]?.(doc);
  doc.meta.schemaVersion = SCHEMA_VERSION;
  return doc;
}
