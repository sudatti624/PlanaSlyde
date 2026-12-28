import { ArrowDownToLine, ArrowUpToLine, Copy, Lock, Maximize, SquareDashedMousePointer, Trash2 } from "lucide-react";
import { ContextMenu } from "radix-ui";
import { deleteSelection, duplicateSelection, restackSelection, selectAll, updateSelection } from "@/editor/actions";
import { useEditor, useT } from "../hooks";
import { menuContent, menuItem, menuSeparator, menuShortcut } from "../primitives/menu";

export function CanvasMenu({ onFit }: { onFit: () => void }) {
  const t = useT();
  const hasSelection = useEditor((s) => s.selection.length > 0);
  return (
    <ContextMenu.Portal>
      <ContextMenu.Content className={menuContent}>
        {hasSelection ? (
          <>
            <ContextMenu.Item className={menuItem} onSelect={duplicateSelection}><Copy aria-hidden />{t("duplicate")}<span className={menuShortcut}>Ctrl+D</span></ContextMenu.Item>
            <ContextMenu.Item className={menuItem} onSelect={() => restackSelection("front")}><ArrowUpToLine aria-hidden />{t("toFront")}<span className={menuShortcut}>Ctrl+Shift+]</span></ContextMenu.Item>
            <ContextMenu.Item className={menuItem} onSelect={() => restackSelection("back")}><ArrowDownToLine aria-hidden />{t("toBack")}<span className={menuShortcut}>Ctrl+Shift+[</span></ContextMenu.Item>
            <ContextMenu.Item className={menuItem} onSelect={() => updateSelection("hVisibility", (n) => ({ ...n, locked: true }))}><Lock aria-hidden />{t("lock")}</ContextMenu.Item>
            <ContextMenu.Separator className={menuSeparator} />
            <ContextMenu.Item className={menuItem} onSelect={deleteSelection}><Trash2 aria-hidden />{t("delete")}<span className={menuShortcut}>Delete</span></ContextMenu.Item>
          </>
        ) : (
          <>
            <ContextMenu.Item className={menuItem} onSelect={selectAll}><SquareDashedMousePointer aria-hidden />{t("selectAll")}<span className={menuShortcut}>Ctrl+A</span></ContextMenu.Item>
            <ContextMenu.Item className={menuItem} onSelect={onFit}><Maximize aria-hidden />{t("zoomFit")}<span className={menuShortcut}>Ctrl+0</span></ContextMenu.Item>
          </>
        )}
      </ContextMenu.Content>
    </ContextMenu.Portal>
  );
}
