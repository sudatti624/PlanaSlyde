import { updateSelection } from "@/editor/actions";
import type { CornerRadii, ImageNode, SceneNode, ShapeNode, VideoNode } from "@/engine/model";
import type { MessageKey } from "@/i18n/messages";
import { useT } from "../hooks";
import { SliderRow } from "../primitives/Fields";

export type CornerNode = ShapeNode | ImageNode | VideoNode;
export const hasCorners = (n: SceneNode): n is CornerNode => n.type === "image" || n.type === "video" || (n.type === "shape" && n.shape === "rectangle");

/** Fractions of the shorter side, and the radius of the sample. Half of the side makes a circle out of a square. */
const PRESETS: [MessageKey, number, number][] = [["cornerNone", 0, 0], ["cornerSoft", 0.06, 5], ["cornerRound", 0.16, 9], ["cornerFull", 0.5, 14]];
const shorter = (n: { width: number; height: number }) => Math.min(n.width, n.height);

export const setCorners = (radii: (n: CornerNode) => CornerRadii, key?: string) =>
  updateSelection("hStyle", (n) => (hasCorners(n) ? { ...n, cornerRadii: radii(n) } : n), key);

/** Shows what each choice looks like, and the exact value below. */
export function Corners({ node }: { node: CornerNode }) {
  const t = useT();
  const limit = Math.max(1, Math.round(shorter(node) / 2));
  const [radius] = node.cornerRadii;
  const even = node.cornerRadii.every((r) => r === radius);
  return (
    <>
      <div role="group" aria-label={t("cornerRadius")} className="grid grid-cols-4 gap-1.5">
        {PRESETS.map(([label, part, sample]) => (
          <button key={label} type="button" aria-pressed={even && Math.abs(Math.min(radius, limit) - shorter(node) * part) < 1}
            onClick={() => setCorners((n) => { const r = Math.round(shorter(n) * part); return [r, r, r, r]; })}
            className="grid justify-items-center gap-1.5 rounded-control bg-field px-1 pt-2.5 pb-1.5 text-xs transition-colors hover:bg-hover aria-pressed:font-medium aria-pressed:ring-2 aria-pressed:ring-selection">
            <span aria-hidden className="size-7 border-2 border-ink-soft bg-active" style={{ borderRadius: sample }} />
            {t(label)}
          </button>
        ))}
      </div>
      <SliderRow label={t("cornerRadius")} value={radius} max={limit} onChange={(r) => setCorners(() => [r, r, r, r], "radius")} />
    </>
  );
}
