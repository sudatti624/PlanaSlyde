import { z } from "zod";
import { cloneNodes } from "@/engine/commands";
import { createText, fitTextBox } from "@/engine/factory";
import { boundsOf, unionBounds, type Point } from "@/engine/geometry";
import { documentMetaSchema, slideSchema, type AssetInfo, type SceneNode } from "@/engine/model";
import { addNodes, deleteSelection, insertImages } from "./actions";
import { assetBytes } from "./assets";
import { currentDocument, documentStore } from "./documentStore";
import { notify, selectedNodes } from "./editorStore";
import { t } from "./settings";

const MIME = "application/x-planaslyde+json";
const contentSchema = z.object({ nodes: slideSchema.shape.nodes, assets: documentMetaSchema.shape.assets });

function serializeSelection(): { json: string; text: string } | null {
  const nodes = selectedNodes();
  const doc = currentDocument(documentStore.getState());
  if (nodes.length === 0 || !doc) return null;
  const assets: Record<string, AssetInfo> = {};
  for (const n of nodes) {
    const info = n.type === "image" ? doc.assets[n.assetId] : undefined;
    if (info) assets[info.id] = info;
  }
  const text = nodes.flatMap((n) => (n.type === "text" ? [n.text] : [])).join("\n");
  return { json: JSON.stringify({ nodes, assets }), text };
}

/** What was copied last. Menus cannot read our own format back from the clipboard. */
let copied: { json: string; text: string } | null = null;

export function handleCopy(e: ClipboardEvent, cut: boolean): void {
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
  const { nodes, assets } = content.data;
  const available = nodes.filter((n) => n.type !== "image" || (assets[n.assetId]?.id === n.assetId && assetBytes(n.assetId)));
  const bounds = at && unionBounds(available.map(boundsOf));
  const placed = bounds
    ? cloneNodes(available).map((n) => ({ ...n, x: n.x + at.x - bounds.x - bounds.width / 2, y: n.y + at.y - bounds.y - bounds.height / 2 }))
    : cloneNodes(available, 32);
  addNodes(placed, "paste", Object.values(assets).filter((a) => assetBytes(a.id)));
}

export function handlePaste(e: ClipboardEvent): void {
  const data = e.clipboardData;
  const doc = currentDocument(documentStore.getState());
  if (!data || !doc) return;
  e.preventDefault();
  const json = data.getData(MIME);
  if (json) return pasteNodes(json);
  const images = [...data.files].filter((f) => f.type.startsWith("image/"));
  if (images.length > 0) return void insertImages(images);
  pasteText(data.getData("text/plain"));
}

function pasteText(content: string, at?: Point): void {
  const doc = currentDocument(documentStore.getState());
  const text = content.slice(0, 20_000);
  if (!doc || !text.trim()) return;
  const { width, height } = doc.slideSize;
  const node: SceneNode = createText(t("text"), text, { y: at?.y ?? height * 0.35, height: 0, ...fitTextBox(at?.x ?? width * 0.2, width * 0.6, width) });
  addNodes([node], "paste");
}

const sameText = (a: string, b: string) => a.replaceAll("\r\n", "\n") === b.replaceAll("\r\n", "\n");

/** Pastes at a place on the slide. Our own objects win while the clipboard still holds what was copied with them. */
export async function pasteAt(at: Point): Promise<void> {
  let text = "";
  const images: File[] = [];
  try {
    for (const item of await navigator.clipboard.read()) {
      const image = item.types.find((type) => type.startsWith("image/"));
      if (image) images.push(new File([await item.getType(image)], t("image"), { type: image }));
      else if (item.types.includes("text/plain")) text = await (await item.getType("text/plain")).text();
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
  if (images.length > 0) await insertImages(images, at);
  else if (copied && sameText(copied.text, text)) pasteNodes(copied.json, at);
  else pasteText(text, at);
}
