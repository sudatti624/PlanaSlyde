/** User actions. Everything the UI, the shortcuts and the canvas trigger goes through here. */
import { shiftLevels, styleLetters } from "@/engine/richText";
import { styleChart } from "@/engine/chart";
import * as commands from "@/engine/commands";
import { createAudio, createImage, createSlide, createVideo } from "@/engine/factory";
import type { Rect } from "@/engine/geometry";
import { layoutNodes, type SlideLayout } from "@/engine/layouts";
import { ungroup } from "@/engine/components";
import { composeSlide, isMaster } from "@/engine/masters";
import { copyStacks } from "@/engine/stack";
import { groupNodes, pickUnit } from "@/engine/groups";
import { isMediaNode } from "@/engine/media";
import { IMAGE_MIME_TYPES, LIMITS, MEDIA_MIME_TYPES, type AssetInfo, type PlanaDocument, type Playback, type SceneNode, type Slide, type SlidePattern, type Stack, type TextNode, type TextStyle } from "@/engine/model";
import { EXTENSIONS } from "@/engine/serialize";
import { cellText, cellOf, cellRange, changeCells, fitTable, styleCells, textsOf, type CellAddress } from "@/engine/table";
import { resizeAnchored } from "@/engine/transform";
import type { MessageKey } from "@/i18n/messages";
import { platform, PlatformError, type SourceFile } from "@/platform";
import { fontsReady, layoutText, loadFonts } from "@/renderer/text";
import { captureFrame, importFile, sourceOf, UnsupportedImageError, UnsupportedMediaError, type Imported } from "./assets";
import { amendDocument, applyChange, commitPreview, currentDocument, discardPreview, documentStore, previewChange } from "./documentStore";
import { cellsIn, currentSlide, editorStore, notify, select, selectedNodes, showSlide, textStyleOf } from "./editorStore";
import { t } from "./settings";

/** Adjusts the height of texts and the rows of tables to their content, keeping the top left corner in place. */
export function fitText(node: SceneNode): SceneNode {
  if (node.type === "table") return fitTable(node, (text) => layoutText(text).height);
  if (node.type !== "text") return node;
  const { height } = layoutText(node);
  if (Math.abs(height - node.height) < 0.01) return node;
  return { ...node, ...resizeAnchored(node, node.width, height, { x: -1, y: -1 }) };
}

/** Text is measured again once the web fonts for its characters have arrived. */
export async function refitWhenFontsReady(nodes: readonly SceneNode[]): Promise<void> {
  const waiting = nodes.filter((n) => !textsOf([n]).every(fontsReady));
  if (waiting.length === 0) return;
  await loadFonts(textsOf(waiting));
  const ids = new Set(waiting.map((n) => n.id));
  amendDocument((doc) => Object.keys(doc.slides).reduce((d, slideId) => commands.updateNodes(d, slideId, ids, fitText), doc));
}

const slideId = () => editorStore.getState().slideId ?? "";

export function updateNodes(ids: readonly string[], label: MessageKey, change: (n: SceneNode) => SceneNode, mergeKey: string | null = null): void {
  const all = (doc: PlanaDocument) => commands.updateNodes(doc, slideId(), ids, (n) => {
    const next = change(n);
    return next === n ? n : fitText(next);
  });
  const doc = currentDocument(documentStore.getState());
  const { editing } = editorStore.getState();
  // Part of the same step as the typing.
  if (editing && doc && ids.includes(editing.nodeId)) {
    const next = all(doc);
    previewChange(() => next);
  } else applyChange(label, all, mergeKey);
  void refitWhenFontsReady(selectedNodes());
}

export const updateSelection = (label: MessageKey, change: (n: SceneNode) => SceneNode, mergeKey: string | null = null) =>
  updateNodes(editorStore.getState().selection, label, change, mergeKey && `${mergeKey}:${editorStore.getState().selection.join()}`);

/** While a text is being edited, only what is selected in it changes. */
export function styleText(style: Partial<TextStyle>, mergeKey: string | null = null): void {
  const { editing, textRange } = editorStore.getState();
  const change = (n: SceneNode): SceneNode => {
    if (n.locked) return n;
    if (n.type === "text") return styleLetters(n, style, editing ? textRange : null);
    if (n.type === "chart") return styleChart(n, style);
    if (n.type !== "table") return n;
    return styleCells(n, editing?.cell ? cellRange(n, editing.cell) : cellsIn(n, editorStore.getState()), style);
  };
  updateSelection("hStyle", change, mergeKey);
}

/** Moves the selected paragraphs of a list, or all of them, further in or out. */
export function shiftList(by: 1 | -1): void {
  const { editing, textRange } = editorStore.getState();
  updateSelection("hStyle", (n) => (n.type === "text" && !n.locked && n.style.list !== "none" ? shiftLevels(n, by, editing ? textRange : null) : n));
}

export const isBold = (style: TextStyle) => style.fontWeight >= 600;

/** The first selected text decides for all of them. */
export function toggleText(what: "bold" | "italic" | "underline"): void {
  const style = selectedNodes().flatMap((n) => (n.locked ? [] : textStyleOf(n, editorStore.getState()) ?? []))[0];
  if (!style) return;
  styleText(what === "bold" ? { fontWeight: isBold(style) ? 400 : 700 } : { [what]: !style[what] });
}

export const updateNotes = (id: string, notes: string) =>
  applyChange("notes", (doc) => commands.updateSlide(doc, id, (s) => (s.notes === notes ? s : { ...s, notes: notes.slice(0, LIMITS.notesLength) })), `notes:${id}`);

/** A slide that changes its background no longer follows its master, but starts with the look of it. */
function ownBackground(doc: PlanaDocument, slide: Slide): Partial<Slide> {
  const master = slide.masterBackground ? doc.slides[slide.masterId ?? ""] : undefined;
  return master ? { masterBackground: false, pattern: master.pattern } : {};
}

export const updateBackground = (background: Slide["background"], mergeKey: string | null = null) =>
  applyChange("hStyle", (doc) => commands.updateSlide(doc, slideId(), (s) => ({ ...s, background, ...ownBackground(doc, s) })), mergeKey && `${mergeKey}:${slideId()}`);

export const updatePattern = (change: Partial<SlidePattern>, mergeKey: string | null = null) =>
  applyChange("hStyle", (doc) => commands.updateSlide(doc, slideId(), (s) => {
    const own = ownBackground(doc, s);
    return { ...s, ...own, pattern: { ...(own.pattern ?? s.pattern), ...change } };
  }), mergeKey && `${mergeKey}:${slideId()}`);

export function addNodes(nodes: readonly SceneNode[], label: MessageKey = "hAdd", assets: readonly AssetInfo[] = [], stacks: readonly Stack[] = []): void {
  if (nodes.length === 0) return;
  applyChange(label, (doc) => commands.addNodes(assets.reduce(commands.addAsset, doc), slideId(), nodes, stacks));
  select(nodes.map((n) => n.id));
  void refitWhenFontsReady(nodes);
}

const unlockedSelection = () => selectedNodes().filter((n) => !n.locked).map((n) => n.id);

export const deleteSelection = () => {
  const ids = unlockedSelection();
  applyChange("delete", (doc) => commands.removeNodes(doc, slideId(), ids));
};
export function duplicateSelection(): void {
  const nodes = selectedNodes();
  const slide = currentSlide();
  const copies = commands.cloneNodes(nodes, 32, slide?.nodes);
  addNodes(copies, "duplicate", [], copyStacks(slide?.stacks ?? [], nodes, copies));
}
export const restackSelection = (move: commands.StackMove) =>
  applyChange("hOrder", (doc) => commands.restack(doc, slideId(), editorStore.getState().selection, move));
export const moveLayer = (id: string, toIndex: number) => applyChange("hOrder", (doc) => commands.moveNode(doc, slideId(), id, toIndex));
export function groupSelection(): void {
  const { selection } = editorStore.getState();
  applyChange("group", (doc) => groupNodes(doc, slideId(), selection));
  select(selection);
}
export const ungroupSelection = () => applyChange("ungroup", (doc) => ungroup(doc, slideId(), editorStore.getState().selection));
export const alignSelection = (alignment: commands.Alignment) =>
  applyChange("hAlign", (doc) => commands.alignNodes(doc, slideId(), unlockedSelection(), alignment));
export const distributeSelection = (axis: "x" | "y") =>
  applyChange("hAlign", (doc) => commands.distributeNodes(doc, slideId(), unlockedSelection(), axis));
export const nudgeSelection = (dx: number, dy: number) =>
  updateNodes(unlockedSelection(), "hMove", (n) => ({ ...n, x: n.x + dx, y: n.y + dy }), `nudge:${editorStore.getState().selection.join()}`);
/** Escape: from a member to its group, then to nothing. */
export function leaveGroup(): void {
  const { scope } = editorStore.getState();
  const [node] = selectedNodes();
  const nodes = currentSlide()?.nodes;
  if (scope.length === 0 || !node || !nodes) return select([]);
  const outer = pickUnit(nodes, node, scope.slice(0, -1));
  select(outer.ids, outer.scope);
}

export const selectAll = () => select(currentSlide()?.nodes.filter((n) => n.visible && !n.locked).map((n) => n.id) ?? []);

// Slides

const slideName = (doc: PlanaDocument) => `${t("slide")} ${doc.slideOrder.length + 1}`;

/** A new slide looks like the one before it. After a master, it uses that. */
export const inherit = (doc: PlanaDocument, from: Slide | undefined): Partial<Slide> =>
  !from ? {} : isMaster(doc, from.id) ? { background: from.background, pattern: from.pattern, masterId: from.id, masterBackground: true }
    : { background: from.background, pattern: from.pattern, masterId: from.masterId, masterBackground: from.masterBackground };

export function addSlide(layout: SlideLayout = "blank"): void {
  let id = "";
  let nodes: SceneNode[] = [];
  applyChange("addSlide", (doc) => {
    const current = doc.slides[slideId()];
    const empty = { ...createSlide(slideName(doc)), ...inherit(doc, current) };
    nodes = layoutNodes(layout, doc.slideSize, composeSlide(doc, empty).background, { title: t("sampleTitle"), subtitle: t("sampleSubtitle"), body: t("sampleBody") }).map(fitText);
    const slide = { ...empty, nodes };
    id = slide.id;
    return commands.insertSlide(doc, slide, current && doc.slideOrder.includes(current.id) ? current.id : (doc.slideOrder.at(-1) ?? null));
  });
  if (id) showSlide(id);
  if (nodes[0]) select([nodes[0].id]);
  void refitWhenFontsReady(nodes);
}

export function duplicateSlide(source: string): void {
  let id = "";
  applyChange("duplicate", (doc) => {
    const slide = doc.slides[source];
    if (!slide) return doc;
    const copy = commands.cloneSlide(slide, slide.name + t("copySuffix"));
    id = copy.id;
    return commands.insertSlide(doc, copy, source);
  });
  if (id) showSlide(id);
}

export function deleteSlide(target: string): void {
  const doc = currentDocument(documentStore.getState());
  if (!doc || doc.slideOrder.length <= 1) return;
  const index = doc.slideOrder.indexOf(target);
  if (editorStore.getState().slideId === target) showSlide(doc.slideOrder[index + 1] ?? doc.slideOrder[index - 1] ?? "");
  applyChange("delete", (d) => commands.removeSlide(d, target));
}

export const moveSlide = (target: string, toIndex: number) => applyChange("hOrder", (doc) => commands.moveSlide(doc, target, toIndex));

export function stepSlide(step: 1 | -1): void {
  const doc = currentDocument(documentStore.getState());
  const next = doc?.slideOrder[doc.slideOrder.indexOf(slideId()) + step];
  if (next) showSlide(next);
}

export const renameProject = (title: string) =>
  applyChange("hRename", (doc) => (doc.title === title || !title.trim() ? doc : { ...doc, title: title.trim().slice(0, 200) }));

// Text editing: the whole session, from opening the editor to leaving it, is one step.

export function startTextEditing(node: SceneNode, isNew = false): void {
  if (node.type !== "text" || node.locked) return;
  if (isNew) previewChange((doc) => commands.addNodes(doc, slideId(), [fitText(node)]));
  editorStore.setState({ editing: { nodeId: node.id, isNew }, selection: [node.id], tool: "select" });
}

export function startCellEditing(nodeId: string, cell: CellAddress): void {
  const node = currentSlide()?.nodes.find((n) => n.id === nodeId);
  if (node?.type !== "table" || node.locked) return;
  const { top: row, left: column } = cellRange(node, cell);
  const at = { row, column };
  editorStore.setState({ editing: { nodeId, isNew: false, cell: at }, cells: { nodeId, from: at, to: at }, selection: [nodeId], tool: "select" });
}

export type TypedText = Pick<TextNode, "text" | "spans" | "levels" | "style">;

/** Changes the text that is being edited. Cells keep only the letters. */
export function typeText(change: (n: TextNode) => TypedText): void {
  const { editing } = editorStore.getState();
  const doc = currentDocument(documentStore.getState());
  if (!editing || !doc) return;
  const next = commands.updateNodes(doc, slideId(), [editing.nodeId], (n) => {
    if (n.type === "text") return fitText({ ...n, ...change(n) });
    const { cell } = editing;
    return n.type === "table" && cell ? fitText(changeCells(n, cellRange(n, cell), () => ({ ...cellOf(n, cell), text: change(cellText(n, cell)).text.slice(0, LIMITS.cellText) }))) : n;
  });
  previewChange(() => next);
}

export function finishTextEditing(): void {
  const { editing } = editorStore.getState();
  if (!editing) return;
  const node = currentSlide()?.nodes.find((n) => n.id === editing.nodeId);
  editorStore.setState({ editing: null, textRange: null });
  if (node?.type === "text" && node.text.trim() === "") {
    discardPreview();
    if (!editing.isNew) applyChange("delete", (doc) => commands.removeNodes(doc, slideId(), [editing.nodeId]));
    return;
  }
  if (documentStore.getState().preview) commitPreview(editing.isNew ? "hAdd" : "hEditText");
  if (node) void refitWhenFontsReady([node]);
}

// Pictures, video and audio

const importError = (e: unknown): MessageKey => {
  if (e instanceof UnsupportedImageError) return "errFileType";
  if (e instanceof UnsupportedMediaError) return "errMediaCodec";
  if (e instanceof PlatformError) return e.code === "limit-exceeded" ? "errMediaSize" : `err.${e.code}`;
  return "err.invalid-file";
};

function nodeFor({ info, poster }: Imported, rect: Rect): SceneNode {
  if (poster === undefined) return createImage(info, rect);
  return info.width > 0 ? createVideo(info, poster, rect) : createAudio(info, rect);
}

/** Asks for files where the platform can do that faster than a page. Returns false where it cannot. */
export function pickFiles(): boolean {
  const { pick } = platform.media;
  if (!pick) return false;
  const extensions = [...IMAGE_MIME_TYPES, ...MEDIA_MIME_TYPES].map((mime) => EXTENSIONS[mime]);
  pick(t("toolMedia"), [...extensions, "jpeg", "mov", "m4b", "oga"]).then(insertSources, (e: unknown) => {
    console.warn(e);
    notify("errImport", e instanceof PlatformError ? `err.${e.code}` : "err.unknown");
  });
  return true;
}

export const insertFiles = (files: Iterable<File>, at?: { x: number; y: number }): Promise<void> => insertSources(Array.from(files, sourceOf), at);

async function insertSources(files: readonly SourceFile[], at?: { x: number; y: number }): Promise<void> {
  const nodes: SceneNode[] = [];
  const assets: AssetInfo[] = [];
  const project = currentDocument(documentStore.getState())?.id;
  for (const file of files) {
    try {
      const imported = await importFile(file, (part) => editorStore.setState({ importing: { name: file.name, part } }));
      const { info, poster } = imported;
      const doc = currentDocument(documentStore.getState());
      // Another project may have been opened meanwhile.
      if (!doc || doc.id !== project) return;
      const size = doc.slideSize;
      const button = Math.min(size.width, size.height) * 0.12;
      const [w, h] = info.width > 0 ? [info.width, info.height] : [button, button];
      const room = (part: number) => Math.min((size.width * part) / w, (size.height * part) / h);
      // The size of a drawing says little, because it stays sharp. Icons would be tiny.
      const scale = info.mime === "image/svg+xml" ? Math.max(room(0.4), Math.min(1, room(0.6))) : Math.min(1, room(0.6));
      const width = w * scale;
      const height = h * scale;
      const offset = nodes.length * 32;
      const center = at ?? { x: size.width / 2, y: size.height / 2 };
      assets.push(info, ...(poster ? [poster] : []));
      nodes.push(nodeFor(imported, { x: center.x - width / 2 + offset, y: center.y - height / 2 + offset, width, height }));
    } catch (e) {
      console.warn(e);
      notify("errImport", importError(e), { name: file.name });
    } finally {
      editorStore.setState({ importing: null });
    }
  }
  addNodes(nodes, "hAdd", assets);
}

export const changePlayback = (change: (p: Playback) => Playback, key?: string): void =>
  updateSelection("hStyle", (n) => (isMediaNode(n) ? { ...n, playback: change(n.playback) } : n), key);

/** Lets the picture a player shows stand for the video. */
export async function setPoster(nodeId: string, player: HTMLVideoElement): Promise<void> {
  const slide = currentSlide();
  const node = slide?.nodes.find((n) => n.id === nodeId);
  if (!slide || node?.type !== "video") return;
  try {
    const info = await captureFrame(player, node.name);
    applyChange("hStyle", (doc) => commands.updateNodes(commands.addAsset(doc, info), slide.id, [nodeId], (n) => (n.type === "video" ? { ...n, posterId: info.id } : n)));
  } catch (e) {
    console.warn(e);
    notify("posterSet", "err.unknown");
  }
}
