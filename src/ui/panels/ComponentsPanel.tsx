import { Component as ComponentIcon, Pencil, Trash2 } from "lucide-react";
import { ContextMenu } from "radix-ui";
import { useMemo, useState } from "react";
import { createComponent, deleteComponent, insertComponent, renameComponent } from "@/editor/reuseActions";
import { countInstances } from "@/engine/components";
import { createSlide } from "@/engine/factory";
import { boundsOf, unionBounds } from "@/engine/geometry";
import type { Component, PlanaDocument, Slide } from "@/engine/model";
import { useDocument, useSelectedNodes, useT } from "../hooks";
import { Button } from "../primitives/Button";
import { menuContent, menuItem, menuSeparator } from "../primitives/menu";
import { Thumbnail } from "./Thumbnail";

/** The component in the middle of a sheet that is just large enough. */
function sheetOf(component: Component): { slide: Slide; size: PlanaDocument["slideSize"] } {
  const bounds = unionBounds(component.nodes.map(boundsOf)) ?? { x: 0, y: 0, width: 100, height: 100 };
  const margin = Math.max(bounds.width, bounds.height) * 0.1 + 4;
  const width = Math.max(bounds.width + margin * 2, ((bounds.height + margin * 2) * 4) / 3);
  const height = (width * 3) / 4 >= bounds.height + margin * 2 ? (width * 3) / 4 : bounds.height + margin * 2;
  const dx = (width - bounds.width) / 2 - bounds.x;
  const dy = (height - bounds.height) / 2 - bounds.y;
  return { size: { width, height }, slide: { ...createSlide(component.name), id: component.id, nodes: component.nodes.map((n) => ({ ...n, x: n.x + dx, y: n.y + dy })) } };
}

function Item({ component, doc }: { component: Component; doc: PlanaDocument }) {
  const t = useT();
  const [renaming, setRenaming] = useState(false);
  const { slide, size } = useMemo(() => sheetOf(component), [component]);
  const uses = useMemo(() => countInstances(doc, component.id), [doc, component.id]);
  return (
    <li>
      <ContextMenu.Root>
        <ContextMenu.Trigger asChild>
          <button type="button" title={t("insertComponent")} aria-label={component.name} onClick={() => insertComponent(component.id)} className="block w-full rounded-[13px] border-2 border-transparent p-0.5 transition-colors hover:border-active">
            <Thumbnail slide={slide} size={size} assets={doc.assets} />
          </button>
        </ContextMenu.Trigger>
        <ContextMenu.Portal>
          <ContextMenu.Content className={menuContent} onCloseAutoFocus={(e) => e.preventDefault()}>
            <ContextMenu.Item className={menuItem} onSelect={() => insertComponent(component.id)}><ComponentIcon aria-hidden />{t("insertComponent")}</ContextMenu.Item>
            <ContextMenu.Item className={menuItem} onSelect={() => setRenaming(true)}><Pencil aria-hidden />{t("hRename")}</ContextMenu.Item>
            <ContextMenu.Separator className={menuSeparator} />
            <ContextMenu.Item className={menuItem} onSelect={() => deleteComponent(component.id)}><Trash2 aria-hidden />{t("delete")}</ContextMenu.Item>
          </ContextMenu.Content>
        </ContextMenu.Portal>
      </ContextMenu.Root>
      {renaming ? (
        <input
          autoFocus aria-label={t("hRename")} defaultValue={component.name} maxLength={200}
          className="h-7 w-full min-w-0 rounded-lg bg-canvas px-1.5 text-xs outline-none select-text focus:ring-2 focus:ring-selection"
          onFocus={(e) => e.target.select()}
          onBlur={(e) => {
            setRenaming(false);
            renameComponent(component.id, e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") setRenaming(false);
          }}
        />
      ) : (
        <p className="flex gap-1.5 px-1.5 py-1 text-xs text-ink-soft" onDoubleClick={() => setRenaming(true)}><span className="truncate">{component.name}</span><span className="ml-auto shrink-0 tabular-nums">{t("usedTimes", { n: uses })}</span></p>
      )}
    </li>
  );
}

/** Things to use again and again. */
export function ComponentsPanel() {
  const t = useT();
  const doc = useDocument();
  const nodes = useSelectedNodes();
  if (!doc) return null;
  const list = Object.values(doc.components);
  return (
    <div className="grid gap-2 px-3 pt-1 pb-3">
      {list.length === 0 && <p className="px-1 py-1 leading-relaxed text-ink-soft">{t("componentsEmpty")}</p>}
      <ul className="grid grid-cols-2 gap-1.5">{list.map((c) => <Item key={c.id} component={c} doc={doc} />)}</ul>
      {nodes.length > 0 && <Button variant="soft" onClick={createComponent}><ComponentIcon aria-hidden />{t("makeComponent")}</Button>}
    </div>
  );
}
