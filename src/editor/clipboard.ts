import { z } from "zod";
import { chartGrid } from "@/engine/chart";
import { cloneNodes } from "@/engine/commands";
import { createText, fitTextBox } from "@/engine/factory";
import { boundsOf, unionBounds, type Point } from "@/engine/geometry";
import { assetsOf } from "@/engine/media";
import { copyStacks } from "@/engine/stack";
import { isSvg } from "@/engine/svg";
import { parseTabText, toTabText } from "@/engine/table";
import { documentMetaSchema, slideSchema, type AssetInfo, type SceneNode } from "@/engine/model";
import { addNodes, deleteSelection, insertFiles } from "./actions";
import { hasAsset, isAvailable } from "./assets";
import { currentDocument, documentStore } from "./documentStore";
import { cellsIn, currentSlide, editorStore, notify, selectedNodes, selectedTable } from "./editorStore";
import { clearCells, insertTable, pasteCells } from "./tableActions";
import { t } from "./settings";

const MIME = "application/x-planaslyde+json";
const contentSchema = z.object({ nodes: slideSchema.shape.nodes, stacks: slideSchema.shape.stacks, assets: documentMetaSchema.shape.assets });

function serializeSelection(): { json: string; text: string } | null {
  const nodes = selectedNodes();
  const doc = currentDocument(documentStore.getState());
  if (nodes.length === 0 || !doc) return null;
  const assets: Record<string, AssetInfo> = {};
  for (const n of nodes) {
    for (const id of assetsOf(n)) {
      const info = doc.assets[id];
      if (info) assets[id] = info;
    }
  }
  const text = nodes.flatMap((n) => (n.type === "text" ? [n.text] : n.type === "table" ? [toTabText(n)] : n.type === "chart" ? [chartGrid(n).map((line) => line.join("\t")).join("\n")] : [])).join("\n");
  return { json: JSON.stringify({ nodes, stacks: currentSlide()?.stacks.filter((s) => nodes.some((n) => n.groups.includes(s.group))) ?? [], assets }), text };
}

/** What was copied last. Menus cannot read our own format back from the clipboard. */
let copied: { json: string; text: string } | null = null;

/** The text of the selected cells. */
function selectedCellText(): string | null {
  const table = selectedTable();
  const range = table && cellsIn(table, editorStore.getState());
  return table && range ? toTabText(table, range) : null;
}

/** Rows and columns from a spreadsheet, a document or a web page. */
export const readTable = (data: DataTransfer) => parseTabText(data.getData("text/plain"), /<table[\s>]/i.test(data.getData("text/html")));

export function handleCopy(e: ClipboardEvent, cut: boolean): void {
  const cells = selectedCellText();
  if (cells !== null && e.clipboardData) {
    copied = null;
    e.clipboardData.setData("text/plain", cells);
    e.preventDefault();
    if (cut) clearCells();
    return;
  }
  const content = serializeSelection();
  if (!content || !e.clipboardData) return;
  copied = content;
  e.clipboardData.setData(MIME, content.json);
  if (content.text) e.clipboardData.setData("text/plain", content.text);
  e.preventDefault();
  if (cut) deleteSelection();
}

/** Copies from a menu, where no keyboard shortcut has told the browser to. */
export function copySelection(cut = false): void {
  const listener = (e: ClipboardEvent) => {
    e.stopImmediatePropagation();
    handleCopy(e, cut);
  };
  window.addEventListener("copy", listener, { capture: true });
  document.execCommand("copy");
  window.removeEventListener("copy", listener, { capture: true });
}

function pasteNodes(json: string, at?: Point): void {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return;
  }
  // Any program can write to the clipboard, so the content is validated like a file.
  const content = contentSchema.safeParse(raw);
  if (!content.success) return;
  const { nodes, stacks, assets } = content.data;
  const components = currentDocument(documentStore.getState())?.components ?? {};
  const available = nodes.filter((n) => assetsOf(n).every((id) => isAvailable(assets[id], id)));
  const bounds = at && unionBounds(available.map(boundsOf));
  const copies = cloneNodes(available, bounds ? 0 : 32).map((n) => (n.part && !components[n.part.component] ? { ...n, part: null } : n));
  const slides = currentDocument(documentStore.getState())?.slides ?? {};
  // It may come from another presentation.
  const linked = copies.map((n) => (n.action?.type === "slide" && !slides[n.action.slide] ? { ...n, action: null } : n));
  const placed = bounds
    ? linked.map((n) => ({ ...n, x: n.x + at.x - bounds.x - bounds.width / 2, y: n.y + at.y - bounds.y - bounds.height / 2 }))
    : linked;
  addNodes(placed, "paste", Object.values(assets).filter((a) => hasAsset(a.id)), copyStacks(stacks, available, copies));
}

export function handlePaste(e: ClipboardEvent): void {
  const data = e.clipboardData;
  const doc = currentDocument(documentStore.getState());
  if (!data || !doc) return;
  e.preventDefault();
  const json = data.getData(MIME);
  if (json) return pasteNodes(json);
  // Before pictures: spreadsheets add one of the copied cells.
  const table = readTable(data);
  if (table) return pasteCells(table) ? undefined : insertTable(table, undefined, "paste");
  const plain = data.getData("text/plain");
  if (plain && data.files.length === 0 && pasteCells([[plain]])) return;
  const files = [...data.files].filter((f) => /^(image|video|audio)\//.test(f.type));
  if (files.length > 0) return void insertFiles(files);
  pasteText(plain);
}

function pasteText(content: string, at?: Point): void {
  const doc = currentDocument(documentStore.getState());
  // Drawing programs copy pictures as the text of an SVG file.
  if (isSvg(new TextEncoder().encode(content))) return void insertFiles([new File([content], "SVG")], at);
  const text = content.slice(0, 20_000);
  if (!doc || !text.trim()) return;
  const { width, height } = doc.slideSize;
  const node: SceneNode = createText(t("text"), text, { y: at?.y ?? height * 0.35, height: 0, ...fitTextBox(at?.x ?? width * 0.2, width * 0.6, width) });
  addNodes([node], "paste");
}

const sameText = (a: string, b: string) => a.replaceAll("\r\n", "\n") === b.replaceAll("\r\n", "\n");

/** Pastes at a place on the slide. Our own objects win while the clipboard still holds what was copied with them. */
export async function pasteAt(at?: Point): Promise<void> {
  let text = "";
  let html = "";
  const images: File[] = [];
  try {
    for (const item of await navigator.clipboard.read()) {
      const image = item.types.find((type) => type.startsWith("image/"));
      if (image) images.push(new File([await item.getType(image)], t("image"), { type: image }));
      if (item.types.includes("text/plain")) text = await (await item.getType("text/plain")).text();
      if (item.types.includes("text/html")) html = await (await item.getType("text/html")).text();
    }
  } catch (e) {
    // Without permission, what was copied here can still be pasted.
    if (!copied) {
      console.warn(e);
      notify("paste", "errClipboard");
      return;
    }
    text = copied.text;
  }
  const own = copied && sameText(copied.text, text);
  const table = own ? null : parseTabText(text, /<table[\s>]/i.test(html));
  if (table) {
    if (!pasteCells(table)) insertTable(table, at, "paste");
  } else if (images.length > 0) await insertFiles(images, at);
  else if (copied && own) pasteNodes(copied.json, at);
  else if (!text || !pasteCells([[text]])) pasteText(text, at);
}
