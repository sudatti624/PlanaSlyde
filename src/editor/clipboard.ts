import { z } from "zod";
import { cloneNodes } from "@/engine/commands";
import { createText } from "@/engine/factory";
import { documentMetaSchema, slideSchema, type AssetInfo, type SceneNode } from "@/engine/model";
import { addNodes, deleteSelection, insertImages } from "./actions";
import { assetBytes } from "./assets";
import { currentDocument, documentStore } from "./documentStore";
import { selectedNodes } from "./editorStore";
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

export function handleCopy(e: ClipboardEvent, cut: boolean): void {
  const content = serializeSelection();
  if (!content || !e.clipboardData) return;
  e.clipboardData.setData(MIME, content.json);
  if (content.text) e.clipboardData.setData("text/plain", content.text);
  e.preventDefault();
  if (cut) deleteSelection();
}

function pasteNodes(json: string): void {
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
  addNodes(cloneNodes(available, 32), "paste", Object.values(assets).filter((a) => assetBytes(a.id)));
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
  const text = data.getData("text/plain").slice(0, 20_000);
  if (!text.trim()) return;
  const { width, height } = doc.slideSize;
  const node: SceneNode = createText(t("text"), text, { x: width * 0.2, y: height * 0.35, width: width * 0.6, height: 0 });
  addNodes([node], "paste");
}
