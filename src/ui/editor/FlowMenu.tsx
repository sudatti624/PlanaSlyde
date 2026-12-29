import { Copy, Flag, LayoutGrid, Maximize, Pencil, Play, Plus, Route, Trash2 } from "lucide-react";
import { ContextMenu } from "radix-ui";
import { keyOf } from "@/editor/commands";
import { duplicateSlide } from "@/editor/actions";
import type { CanvasController } from "@/editor/CanvasController";
import { present, setView } from "@/editor/editorStore";
import { arrangeFlow, deleteFlowSelection, makeDefaultEdge, setStartSlide } from "@/editor/flowActions";
import { useEditor, useT } from "../hooks";
import { menuContent, menuItem, menuSeparator, menuShortcut } from "../primitives/menu";

export function FlowMenu({ controller }: { controller: CanvasController | null }) {
  const t = useT();
  const edgeId = useEditor((s) => s.edgeId);
  const selected = useEditor((s) => s.flowSelection);
  const [slideId] = selected;
  const remove = (
    <ContextMenu.Item className={menuItem} onSelect={deleteFlowSelection}><Trash2 aria-hidden />{t("delete")}<span className={menuShortcut}>Delete</span></ContextMenu.Item>
  );
  return (
    <ContextMenu.Portal>
      <ContextMenu.Content className={menuContent}>
        {edgeId ? (
          <>
            <ContextMenu.Item className={menuItem} onSelect={() => makeDefaultEdge(edgeId)}><Route aria-hidden />{t("makeDefault")}</ContextMenu.Item>
            <ContextMenu.Separator className={menuSeparator} />
            {remove}
          </>
        ) : slideId ? (
          <>
            {selected.length === 1 && (
              <>
                <ContextMenu.Item className={menuItem} onSelect={() => setView("slide")}><Pencil aria-hidden />{t("editSlide")}</ContextMenu.Item>
                <ContextMenu.Item className={menuItem} onSelect={() => present(slideId)}><Play aria-hidden />{t("presentFromHere")}<span className={menuShortcut}>{keyOf("presentHere")}</span></ContextMenu.Item>
                <ContextMenu.Item className={menuItem} onSelect={() => setStartSlide(slideId)}><Flag aria-hidden />{t("makeStart")}</ContextMenu.Item>
                <ContextMenu.Item className={menuItem} onSelect={() => duplicateSlide(slideId)}><Copy aria-hidden />{t("duplicate")}</ContextMenu.Item>
                <ContextMenu.Separator className={menuSeparator} />
              </>
            )}
            {remove}
          </>
        ) : (
          <>
            <ContextMenu.Item className={menuItem} onSelect={() => controller?.addSlideAtMenu()}><Plus aria-hidden />{t("addSlide")}</ContextMenu.Item>
            <ContextMenu.Item className={menuItem} onSelect={arrangeFlow}><LayoutGrid aria-hidden />{t("autoArrange")}</ContextMenu.Item>
            <ContextMenu.Item className={menuItem} onSelect={() => controller?.fit()}><Maximize aria-hidden />{t("zoomFit")}<span className={menuShortcut}>{keyOf("zoomFit")}</span></ContextMenu.Item>
          </>
        )}
      </ContextMenu.Content>
    </ContextMenu.Portal>
  );
}
