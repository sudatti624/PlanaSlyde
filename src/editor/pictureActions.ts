import { pictureOf } from "@/engine/media";
import { cropNode, type Crop } from "@/engine/picture";
import { updateSelection } from "./actions";
import { currentDocument, documentStore } from "./documentStore";
import { editorStore, selectedNodes } from "./editorStore";

/** Without the picture there is nothing to choose from. */
export function openCrop(): void {
  const [node] = selectedNodes();
  if (node && !node.locked && pictureOf(node)) editorStore.setState({ cropOpen: true });
}
export const closeCrop = () => editorStore.setState({ cropOpen: false });

export function cropSelected(crop: Crop): void {
  const assets = currentDocument(documentStore.getState())?.assets;
  updateSelection("hCrop", (n) => {
    const picture = assets?.[pictureOf(n) ?? ""];
    return picture && (n.type === "image" || n.type === "video") ? cropNode(n, picture, crop) : n;
  });
  closeCrop();
}
