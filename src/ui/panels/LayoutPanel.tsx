import { updateSelection } from "@/editor/actions";
import { sealHistory } from "@/editor/documentStore";
import { normalizeDegrees } from "@/engine/geometry";
import { useSelectedNodes, useT } from "../hooks";
import { NumberInput } from "../primitives/Fields";
import { Section } from "./Section";

export function LayoutPanel() {
  const t = useT();
  const nodes = useSelectedNodes();
  const [node] = nodes;
  // Of several objects, each has a place of its own.
  if (!node || nodes.length > 1) return null;
  const fixedHeight = node.type === "text" || (node.type === "shape" && node.shape === "line");
  const field = (label: string, key: "x" | "y" | "width" | "height" | "rotation", min?: number, disabled = false) => {
    const set = (next: (value: number) => number) =>
      updateSelection(key === "x" || key === "y" ? "hMove" : key === "rotation" ? "hRotate" : "hResize", (n) => ({ ...n, [key]: key === "rotation" ? normalizeDegrees(next(n[key])) : next(n[key]) }), key);
    return (
    <label className={`grid gap-1 ${disabled ? "pointer-events-none opacity-40" : ""}`} inert={disabled}>
      <span
        title={t("dragToChange")}
        className="cursor-ew-resize touch-none text-xs text-ink-soft select-none"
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
    <Section title={t("position")}>
      <div className="grid grid-cols-2 gap-2">
        {field("X", "x")}
        {field("Y", "y")}
        {field(t("width"), "width", 1)}
        {field(t("height"), "height", 1, fixedHeight)}
        {field(t("rotation"), "rotation")}
      </div>
    </Section>
  );
}
