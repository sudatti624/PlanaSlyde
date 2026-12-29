import { ArrowDown, ArrowDownToLine, ArrowUp, ArrowUpToLine, ClipboardPaste, Copy, CopyPlus, Crop, Group, Lock, Maximize, Scissors, SlidersHorizontal, Component, PanelsTopLeft, RefreshCw, Rows3, Spline, SquareDashedMousePointer, Trash2, Ungroup } from "lucide-react";
import { ContextMenu } from "radix-ui";
import { keyOf } from "@/editor/commands";
import { deleteSelection, duplicateSelection, groupSelection, restackSelection, selectAll, ungroupSelection, updateSelection } from "@/editor/actions";
import { copySelection, pasteAt } from "@/editor/clipboard";
import type { CanvasController } from "@/editor/CanvasController";
import { editPoints } from "@/editor/pathTools";
import { createComponent, moveToMaster, selectedGroup, toggleStack, updateComponent } from "@/editor/reuseActions";
import { instanceOf } from "@/engine/components";
import { openCrop } from "@/editor/pictureActions";
import { updateSettings } from "@/editor/settings";
import { canGroup, canUngroup } from "@/engine/groups";
import { useDocument, useEditor, useSlide, useT } from "../hooks";
import { TableItems } from "./TableTools";
import { menuContent, menuItem, menuSeparator, menuShortcut } from "../primitives/menu";

export function CanvasMenu({ controller }: { controller: CanvasController | null }) {
  const t = useT();
  const slide = useSlide();
  const selection = useEditor((s) => s.selection);
  const hasSelection = useEditor((s) => s.selection.length > 0);
  const doc = useDocument();
  const editsText = slide?.nodes.some((n) => (n.type === "text" || n.type === "table") && selection.includes(n.id));
  const [first] = slide?.nodes.filter((n) => selection.includes(n.id)) ?? [];
  const table = selection.length === 1 && first?.type === "table" && !first.locked ? first : null;
  const paste = (
    <ContextMenu.Item className={menuItem} onSelect={() => controller && void pasteAt(controller.menuPosition)}><ClipboardPaste aria-hidden />{t("paste")}<span className={menuShortcut}>Ctrl+V</span></ContextMenu.Item>
  );
  return (
    <ContextMenu.Portal>
      <ContextMenu.Content className={menuContent}>
        {hasSelection ? (
          <>
            <ContextMenu.Item className={menuItem} onSelect={() => copySelection(true)}><Scissors aria-hidden />{t("cut")}<span className={menuShortcut}>Ctrl+X</span></ContextMenu.Item>
            <ContextMenu.Item className={menuItem} onSelect={() => copySelection()}><Copy aria-hidden />{t("copy")}<span className={menuShortcut}>Ctrl+C</span></ContextMenu.Item>
            {paste}
            <ContextMenu.Item className={menuItem} onSelect={duplicateSelection}><CopyPlus aria-hidden />{t("duplicate")}<span className={menuShortcut}>{keyOf("duplicate")}</span></ContextMenu.Item>
            <ContextMenu.Item className={menuItem} onSelect={() => updateSettings({ rightOpen: true, rightTab: "format" })}><SlidersHorizontal aria-hidden />{t("details")}{!editsText && <span className={menuShortcut}>{t("doubleClick")}</span>}</ContextMenu.Item>
            <ContextMenu.Separator className={menuSeparator} />
            {selection.length === 1 && (first?.type === "image" || first?.type === "video") && !first.locked && (
              <>
                <ContextMenu.Item className={menuItem} onSelect={openCrop}><Crop aria-hidden />{t("crop")}</ContextMenu.Item>
                <ContextMenu.Separator className={menuSeparator} />
              </>
            )}
            {selection.length === 1 && (first?.type === "path" || first?.type === "shape") && !first.locked && (
              <>
                <ContextMenu.Item className={menuItem} onSelect={editPoints}><Spline aria-hidden />{t("editPoints")}</ContextMenu.Item>
                <ContextMenu.Separator className={menuSeparator} />
              </>
            )}
            {table && <TableItems table={table} menu="context" />}
            {table && <ContextMenu.Separator className={menuSeparator} />}
            <ContextMenu.Item className={menuItem} onSelect={() => restackSelection("front")}><ArrowUpToLine aria-hidden />{t("toFront")}<span className={menuShortcut}>{keyOf("toFront")}</span></ContextMenu.Item>
            <ContextMenu.Item className={menuItem} onSelect={() => restackSelection("forward")}><ArrowUp aria-hidden />{t("forward")}<span className={menuShortcut}>{keyOf("forward")}</span></ContextMenu.Item>
            <ContextMenu.Item className={menuItem} onSelect={() => restackSelection("backward")}><ArrowDown aria-hidden />{t("backward")}<span className={menuShortcut}>{keyOf("backward")}</span></ContextMenu.Item>
            <ContextMenu.Item className={menuItem} onSelect={() => restackSelection("back")}><ArrowDownToLine aria-hidden />{t("toBack")}<span className={menuShortcut}>{keyOf("toBack")}</span></ContextMenu.Item>
            {slide && canGroup(slide.nodes, selection) && <ContextMenu.Item className={menuItem} onSelect={groupSelection}><Group aria-hidden />{t("group")}<span className={menuShortcut}>{keyOf("group")}</span></ContextMenu.Item>}
            {slide && canUngroup(slide.nodes, selection) && <ContextMenu.Item className={menuItem} onSelect={ungroupSelection}><Ungroup aria-hidden />{t("ungroup")}<span className={menuShortcut}>{keyOf("ungroup")}</span></ContextMenu.Item>}
            {slide && (selectedGroup(slide.nodes, selection) !== null || canGroup(slide.nodes, selection)) && <ContextMenu.Item className={menuItem} onSelect={toggleStack}><Rows3 aria-hidden />{t(slide.stacks.some((s) => s.group === selectedGroup(slide.nodes, selection)) ? "stackOff" : "stack")}<span className={menuShortcut}>{keyOf("autoLayout")}</span></ContextMenu.Item>}
            <ContextMenu.Separator className={menuSeparator} />
            {doc && slide && instanceOf(doc, slide, selection)
              ? <ContextMenu.Item className={menuItem} onSelect={updateComponent}><RefreshCw aria-hidden />{t("updateComponentAll")}</ContextMenu.Item>
              : <ContextMenu.Item className={menuItem} onSelect={createComponent}><Component aria-hidden />{t("makeComponent")}<span className={menuShortcut}>{keyOf("component")}</span></ContextMenu.Item>}
            {doc && slide && !doc.masters.includes(slide.id) && <ContextMenu.Item className={menuItem} onSelect={moveToMaster}><PanelsTopLeft aria-hidden />{t("moveToMaster")}</ContextMenu.Item>}
            <ContextMenu.Separator className={menuSeparator} />
            <ContextMenu.Item className={menuItem} onSelect={() => updateSelection("hVisibility", (n) => ({ ...n, locked: true }))}><Lock aria-hidden />{t("lock")}</ContextMenu.Item>
            <ContextMenu.Separator className={menuSeparator} />
            <ContextMenu.Item className={menuItem} onSelect={deleteSelection}><Trash2 aria-hidden />{t("delete")}<span className={menuShortcut}>Delete</span></ContextMenu.Item>
          </>
        ) : (
          <>
            {paste}
            <ContextMenu.Item className={menuItem} onSelect={selectAll}><SquareDashedMousePointer aria-hidden />{t("selectAll")}<span className={menuShortcut}>{keyOf("selectAll")}</span></ContextMenu.Item>
            <ContextMenu.Item className={menuItem} onSelect={() => controller?.fit()}><Maximize aria-hidden />{t("zoomFit")}<span className={menuShortcut}>{keyOf("zoomFit")}</span></ContextMenu.Item>
          </>
        )}
      </ContextMenu.Content>
    </ContextMenu.Portal>
  );
}
