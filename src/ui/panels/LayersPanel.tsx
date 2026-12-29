import { Component, Eye, EyeOff, Film, Image, Volume2, Lock, LockOpen, Type, ChevronDown, ChevronRight, Table, Spline } from "lucide-react";
import { useState } from "react";
import { CHART_ICONS } from "../editor/ChartTools";
import { moveLayer, updateNodes } from "@/editor/actions";
import { editorStore, select } from "@/editor/editorStore";
import { instancesOn } from "@/engine/components";
import type { SceneNode } from "@/engine/model";
import { SHAPE_TOOLS } from "../editor/tools";
import { useDocument, useEditor, useSlide, useT } from "../hooks";
import { IconButton } from "../primitives/Button";
import { cn } from "../primitives/cn";
import { DropLine, useReorder, type Reorder } from "../primitives/reorder";

function NodeIcon({ node }: { node: SceneNode }) {
  const style = "size-4 shrink-0 stroke-[1.75] text-ink-soft";
  if (node.type === "text") return <Type aria-hidden className={style} />;
  if (node.type === "image") return <Image aria-hidden className={style} />;
  if (node.type === "video") return <Film aria-hidden className={style} />;
  if (node.type === "audio") return <Volume2 aria-hidden className={style} />;
  if (node.type === "table") return <Table aria-hidden className={style} />;
  if (node.type === "chart") {
    const { icon: Kind } = CHART_ICONS[node.kind];
    return <Kind aria-hidden className={style} />;
  }
  if (node.type === "path") return <Spline aria-hidden className={style} />;
  const { icon: Icon } = SHAPE_TOOLS[node.shape];
  return <Icon aria-hidden className={style} />;
}
/** Text layers are easier to recognize by what they say. */
const labelOf = (n: SceneNode) => (n.type === "text" && n.text.trim() ? n.text.trim().split("\n")[0] : n.name);

const INDENT = 14;

function GroupRow({ id, depth, count, open, onToggle }: { id: string; depth: number; count: number; open: boolean; onToggle: () => void }) {
  const t = useT();
  const slide = useSlide();
  const selection = useEditor((s) => s.selection);
  const members = slide?.nodes.filter((n) => n.groups.includes(id)) ?? [];
  const selected = members.every((n) => selection.includes(n.id));
  const doc = useDocument();
  const instance = doc && slide ? instancesOn(doc, slide).find((i) => i.group === id) : undefined;
  const component = instance && doc?.components[instance.component];
  const Icon = open ? ChevronDown : ChevronRight;
  return (
    <li className={cn("flex h-9 items-center rounded-control transition-colors hover:bg-hover", selected && "bg-active hover:bg-active")} style={{ marginLeft: depth * INDENT }}>
      <IconButton size="small" icon={Icon} label={t(open ? "collapse" : "expand")} onClick={onToggle} />
      <button type="button" aria-pressed={selected} className="flex h-full min-w-0 flex-1 items-center gap-2 text-left font-medium"
        onClick={() => select(members.map((n) => n.id), members[0]?.groups.slice(0, depth))}>
        {component ? <><Component aria-hidden className="size-4 shrink-0 stroke-[1.75] text-ink-soft" /><span className="truncate">{component.name}</span></> : t("groupOf", { n: count })}
      </button>
    </li>
  );
}

function LayerRow({ node, selected, index, reorder }: { index: number; reorder: Reorder; node: SceneNode; selected: boolean }) {
  const t = useT();
  const [renaming, setRenaming] = useState(false);
  const rename = (name: string) => {
    setRenaming(false);
    if (name.trim()) updateNodes([node.id], "hRename", (n) => (n.name === name ? n : { ...n, name: name.trim() }));
  };
  const toggle = (key: "visible" | "locked") => updateNodes([node.id], "hVisibility", (n) => ({ ...n, [key]: !n[key] }));
  return (
    <li {...reorder.row(index)} className={cn("group/row relative flex h-9 items-center rounded-control pr-1 transition-colors hover:bg-hover", selected && "bg-active hover:bg-active", !node.visible && "text-ink-soft")} style={{ marginLeft: node.groups.length * INDENT }}>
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
            else select([node.id], node.groups);
          }}
          onDoubleClick={() => setRenaming(true)}
        >
          <NodeIcon node={node} />
          <span className="truncate">{labelOf(node)}</span>
        </button>
      )}
      <IconButton
        size="small" icon={node.locked ? Lock : LockOpen} label={t(node.locked ? "unlock" : "lock")} onClick={() => toggle("locked")}
        className={cn(!node.locked && "opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100")}
      />
      <IconButton
        size="small" icon={node.visible ? Eye : EyeOff} label={t(node.visible ? "hide" : "show")} onClick={() => toggle("visible")}
        className={cn(node.visible && "opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100")}
      />
    </li>
  );
}

export function LayersPanel() {
  const t = useT();
  const slide = useSlide();
  const selection = useEditor((s) => s.selection);
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const reorder = useReorder((from, to) => {
    // The list shows the topmost object first.
    const last = (slide?.nodes.length ?? 0) - 1;
    const node = slide?.nodes[last - from];
    if (node) moveLayer(node.id, last - to);
  });
  if (!slide || slide.nodes.length === 0) return <p className="px-4 py-2 leading-relaxed text-ink-soft">{t("layersEmpty")}</p>;
  return (
    <ul className="grid gap-0.5 px-2 pb-3">
      {slide.nodes.toReversed().flatMap((n, i, list) => {
        const before = list[i - 1]?.groups ?? [];
        const same = n.groups.findIndex((g, k) => before[k] !== g);
        const rows = same < 0 ? [] : n.groups.slice(same).flatMap((g, k) => {
          const depth = same + k;
          if (n.groups.slice(0, depth).some((outer) => closed.has(outer))) return [];
          const toggle = () => setClosed((s) => (s.has(g) ? new Set([...s].filter((x) => x !== g)) : new Set([...s, g])));
          return [<GroupRow key={`${g}-${n.id}`} id={g} depth={depth} count={slide.nodes.filter((x) => x.groups.includes(g)).length} open={!closed.has(g)} onToggle={toggle} />];
        });
        return n.groups.some((g) => closed.has(g)) ? rows : [...rows, <LayerRow key={n.id} index={i} reorder={reorder} node={n} selected={selection.includes(n.id)} />];
      })}
    </ul>
  );
}
