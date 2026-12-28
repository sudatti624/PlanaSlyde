import { Eye, EyeOff, Image, Lock, LockOpen, Type } from "lucide-react";
import { useState } from "react";
import { moveLayer, updateNodes } from "@/editor/actions";
import { editorStore, select } from "@/editor/editorStore";
import type { SceneNode } from "@/engine/model";
import { SHAPE_TOOLS } from "../editor/tools";
import { useEditor, useSlide, useT } from "../hooks";
import { IconButton } from "../primitives/Button";
import { cn } from "../primitives/cn";
import { DropLine, useReorder, type Reorder } from "../primitives/reorder";

function NodeIcon({ node }: { node: SceneNode }) {
  const style = "size-4 shrink-0 stroke-[1.75] text-ink-soft";
  if (node.type === "text") return <Type aria-hidden className={style} />;
  if (node.type === "image") return <Image aria-hidden className={style} />;
  const { icon: Icon } = SHAPE_TOOLS[node.shape];
  return <Icon aria-hidden className={style} />;
}
/** Text layers are easier to recognize by what they say. */
const labelOf = (n: SceneNode) => (n.type === "text" && n.text.trim() ? n.text.trim().split("\n")[0] : n.name);

function LayerRow({ node, selected, index, reorder }: { index: number; reorder: Reorder; node: SceneNode; selected: boolean }) {
  const t = useT();
  const [renaming, setRenaming] = useState(false);
  const rename = (name: string) => {
    setRenaming(false);
    if (name.trim()) updateNodes([node.id], "hRename", (n) => (n.name === name ? n : { ...n, name: name.trim() }));
  };
  const toggle = (key: "visible" | "locked") => updateNodes([node.id], "hVisibility", (n) => ({ ...n, [key]: !n[key] }));
  return (
    <li {...reorder.row(index)} className={cn("group relative flex h-9 items-center rounded-control pr-1 transition-colors hover:bg-hover", selected && "bg-active hover:bg-active", !node.visible && "text-ink-soft")}>
      <DropLine reorder={reorder} index={index} className="-top-0.5" />
      {renaming ? (
        <input
          autoFocus
          aria-label={t("hRename")}
          defaultValue={node.name}
          maxLength={200}
          className="mx-1.5 h-7 min-w-0 flex-1 rounded-lg bg-canvas px-2 outline-none select-text focus:ring-2 focus:ring-selection"
          onFocus={(e) => e.target.select()}
          onBlur={(e) => rename(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") setRenaming(false);
          }}
        />
      ) : (
        <button
          type="button"
          aria-pressed={selected}
          {...reorder.source(index)}
          className="flex h-full min-w-0 flex-1 items-center gap-2 rounded-control pl-2.5 text-left"
          onClick={(e) => {
            const { selection } = editorStore.getState();
            if (e.shiftKey || e.ctrlKey) select(selected ? selection.filter((id) => id !== node.id) : [...selection, node.id]);
            else select([node.id]);
          }}
          onDoubleClick={() => setRenaming(true)}
        >
          <NodeIcon node={node} />
          <span className="truncate">{labelOf(node)}</span>
        </button>
      )}
      <IconButton
        size="small" icon={node.locked ? Lock : LockOpen} label={t(node.locked ? "unlock" : "lock")} onClick={() => toggle("locked")}
        className={cn(!node.locked && "opacity-0 group-hover:opacity-100 focus-visible:opacity-100")}
      />
      <IconButton
        size="small" icon={node.visible ? Eye : EyeOff} label={t(node.visible ? "hide" : "show")} onClick={() => toggle("visible")}
        className={cn(node.visible && "opacity-0 group-hover:opacity-100 focus-visible:opacity-100")}
      />
    </li>
  );
}

export function LayersPanel() {
  const t = useT();
  const slide = useSlide();
  const selection = useEditor((s) => s.selection);
  const reorder = useReorder((from, to) => {
    // The list shows the topmost object first.
    const last = (slide?.nodes.length ?? 0) - 1;
    const node = slide?.nodes[last - from];
    if (node) moveLayer(node.id, last - to);
  });
  if (!slide || slide.nodes.length === 0) return <p className="px-4 py-2 leading-relaxed text-ink-soft">{t("layersEmpty")}</p>;
  return (
    <ul className="grid gap-0.5 px-2 pb-3">
      {slide.nodes.toReversed().map((n, i) => <LayerRow key={n.id} index={i} reorder={reorder} node={n} selected={selection.includes(n.id)} />)}
    </ul>
  );
}
