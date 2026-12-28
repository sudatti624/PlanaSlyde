import {
  AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignHorizontalSpaceAround, AlignStartHorizontal,
  AlignStartVertical, AlignVerticalSpaceAround, ArrowDown, ArrowDownToLine, ArrowUp, ArrowUpToLine, type LucideIcon,
} from "lucide-react";
import { alignSelection, distributeSelection, restackSelection, updateSelection } from "@/editor/actions";
import type { Alignment, StackMove } from "@/engine/commands";
import { normalizeDegrees } from "@/engine/geometry";
import type { MessageKey } from "@/i18n/messages";
import { useSelectedNodes, useT } from "../hooks";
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
  const [node] = nodes;
  if (!node) return <p className="px-4 py-2 leading-relaxed text-ink-soft">{t("layersEmpty")}</p>;
  const single = nodes.length === 1;
  const fixedHeight = node.type === "text" || (node.type === "shape" && node.shape === "line");
  const field = (label: string, key: "x" | "y" | "width" | "height" | "rotation", min?: number, disabled = false) => (
    <label className={`flex items-center gap-2 ${disabled ? "pointer-events-none opacity-40" : ""}`} inert={disabled}>
      <span className="w-7 shrink-0 text-ink-soft">{label}</span>
      <NumberInput
        label={label}
        value={node[key]}
        {...(min !== undefined && { min })}
        onChange={(v) => updateSelection(key === "x" || key === "y" ? "hMove" : key === "rotation" ? "hRotate" : "hResize", (n) => ({ ...n, [key]: key === "rotation" ? normalizeDegrees(v) : v }), key)}
      />
    </label>
  );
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
          {nodes.length > 2 && (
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
