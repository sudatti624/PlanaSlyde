import {
  AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignHorizontalSpaceAround, AlignStartHorizontal,
  AlignStartVertical, AlignVerticalSpaceAround, ArrowDown, ArrowDownToLine, ArrowUp, ArrowUpToLine, type LucideIcon,
} from "lucide-react";
import { alignSelection, distributeSelection, restackSelection, updateSelection } from "@/editor/actions";
import { sealHistory } from "@/editor/documentStore";
import type { Alignment, StackMove } from "@/engine/commands";
import { normalizeDegrees } from "@/engine/geometry";
import { selectionUnits } from "@/engine/groups";
import type { MessageKey } from "@/i18n/messages";
import { useSelectedNodes, useSlide, useT } from "../hooks";
import { IconButton } from "../primitives/Button";
import { NumberInput } from "../primitives/Fields";
import { Section } from "./Section";

const ALIGNMENTS: [Alignment, LucideIcon, MessageKey][] = [
  ["left", AlignStartVertical, "alignLeft"],
  ["center", AlignCenterVertical, "alignCenter"],
  ["right", AlignEndVertical, "alignRight"],
  ["top", AlignStartHorizontal, "alignTop"],
  ["middle", AlignCenterHorizontal, "alignMiddle"],
  ["bottom", AlignEndHorizontal, "alignBottom"],
];
const ORDER: [StackMove, LucideIcon, MessageKey][] = [
  ["front", ArrowUpToLine, "toFront"],
  ["forward", ArrowUp, "forward"],
  ["backward", ArrowDown, "backward"],
  ["back", ArrowDownToLine, "toBack"],
];

export function LayoutPanel() {
  const t = useT();
  const nodes = useSelectedNodes();
  const slide = useSlide();
  const [node] = nodes;
  if (!node) return <p className="px-4 py-2 leading-relaxed text-ink-soft">{t("layersEmpty")}</p>;
  const single = nodes.length === 1;
  const units = slide ? selectionUnits(slide.nodes, nodes.map((n) => n.id)).length : 0;
  const fixedHeight = node.type === "text" || (node.type === "shape" && node.shape === "line");
  const field = (label: string, key: "x" | "y" | "width" | "height" | "rotation", min?: number, disabled = false) => {
    const set = (next: (value: number) => number) =>
      updateSelection(key === "x" || key === "y" ? "hMove" : key === "rotation" ? "hRotate" : "hResize", (n) => ({ ...n, [key]: key === "rotation" ? normalizeDegrees(next(n[key])) : next(n[key]) }), key);
    return (
    <label className={`flex items-center gap-2 ${disabled ? "pointer-events-none opacity-40" : ""}`} inert={disabled}>
      <span
        title={t("dragToChange")}
        className="w-7 shrink-0 cursor-ew-resize touch-none text-ink-soft select-none"
        onPointerDown={(e) => {
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId) || e.movementX === 0) return;
          const by = e.movementX * (e.shiftKey ? 10 : 1);
          set((v) => Math.max(min ?? -Infinity, v + by));
        }}
        onPointerUp={sealHistory}
      >
        {label}
      </span>
      <NumberInput
        label={label}
        value={node[key]}
        {...(min !== undefined && { min })}
        onChange={(v) => set(() => v)}
      />
    </label>
    );
  };
  return (
    <>
      {single && (
        <Section title={t("position")}>
          <div className="grid grid-cols-2 gap-2">
            {field("X", "x")}
            {field("Y", "y")}
            {field(t("width"), "width", 1)}
            {field(t("height"), "height", 1, fixedHeight)}
            {field(t("rotation"), "rotation")}
          </div>
        </Section>
      )}
      <Section title={t("arrange")}>
        <div className="-mx-1 grid grid-cols-6">
          {ALIGNMENTS.map(([id, icon, label]) => <IconButton key={id} icon={icon} label={t(label)} onClick={() => alignSelection(id)} />)}
          {units > 2 && (
            <>
              <IconButton icon={AlignHorizontalSpaceAround} label={t("distributeX")} onClick={() => distributeSelection("x")} />
              <IconButton icon={AlignVerticalSpaceAround} label={t("distributeY")} onClick={() => distributeSelection("y")} />
            </>
          )}
        </div>
      </Section>
      <Section title={t("order")}>
        <div className="-mx-1 grid grid-cols-6">
          {ORDER.map(([id, icon, label]) => <IconButton key={id} icon={icon} label={t(label)} onClick={() => restackSelection(id)} />)}
        </div>
      </Section>
    </>
  );
}
