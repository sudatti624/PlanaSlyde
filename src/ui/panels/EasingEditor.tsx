import type { PointerEvent } from "react";
import { sealHistory } from "@/editor/documentStore";
import { EASINGS, type BezierPoints } from "@/engine/easing";
import { clamp } from "@/engine/geometry";
import type { MessageKey } from "@/i18n/messages";
import { useT } from "../hooks";
import { NumberInput } from "../primitives/Fields";
import { Advanced } from "./Section";

const PRESETS: [keyof typeof EASINGS, MessageKey][] = [
  ["smooth", "easeSmooth"], ["linear", "easeLinear"], ["easeIn", "easeIn"], ["easeOut", "easeOut"], ["easeInOut", "easeInOut"],
];
const path = ([a, b, c, d]: BezierPoints) => `M0 1C${a} ${1 - b} ${c} ${1 - d} 1 0`;

type Mutable = [number, number, number, number];
interface EasingEditorProps { value: BezierPoints; onChange: (value: Mutable, mergeKey: string | null) => void }

export function EasingEditor({ value, onChange }: EasingEditorProps) {
  const t = useT();
  const setPoint = (point: 0 | 1, e: PointerEvent<SVGCircleElement>) => {
    const svg = e.currentTarget.ownerSVGElement;
    const matrix = svg?.getScreenCTM();
    if (!matrix) return;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse());
    const next: Mutable = [...value];
    next[point * 2] = clamp(Math.round(p.x * 100) / 100, 0, 1);
    next[point * 2 + 1] = clamp(Math.round((1 - p.y) * 100) / 100, -0.4, 1.4);
    onChange(next, "easing");
  };
  return (
    <>
      <div role="group" aria-label={t("easing")} className="grid grid-cols-5 gap-1.5">
        {PRESETS.map(([id, label]) => {
          const active = EASINGS[id].every((v, i) => v === value[i]);
          return (
            <button key={id} type="button" title={t(label)} aria-label={t(label)} aria-pressed={active} onClick={() => onChange([...EASINGS[id]], null)}
              className="grid aspect-square place-items-center rounded-[10px] bg-field text-ink-soft transition-colors hover:bg-hover aria-pressed:text-selection aria-pressed:ring-2 aria-pressed:ring-selection">
              <svg aria-hidden viewBox="-0.15 -0.15 1.3 1.3" className="size-6"><path d={path(EASINGS[id])} fill="none" stroke="currentColor" strokeWidth=".1" strokeLinecap="round" /></svg>
            </button>
          );
        })}
      </div>
      <Advanced>
        <svg viewBox="-0.1 -0.5 1.2 2" className="mx-auto h-44 touch-none rounded-[12px] bg-field" role="img" aria-label={t("easingCurve")}>
          <rect width="1" height="1" fill="none" stroke="currentColor" strokeWidth=".006" opacity=".25" />
          <path d={path(value)} fill="none" stroke="#8068F5" strokeWidth=".03" strokeLinecap="round" />
          {([0, 1] as const).map((i) => {
            const x = value[i * 2] ?? 0;
            const y = 1 - (value[i * 2 + 1] ?? 0);
            return (
              <g key={i}>
                <line x1={i} y1={1 - i} x2={x} y2={y} stroke="#FF5798" strokeWidth=".014" />
                <circle cx={x} cy={y} r=".055" fill="#FF5798" className="cursor-grab"
                  onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
                  onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && setPoint(i, e)}
                  onPointerUp={sealHistory} />
              </g>
            );
          })}
        </svg>
        <div className="grid grid-cols-4 gap-1.5">
          {(["X1", "Y1", "X2", "Y2"] as const).map((label, i) => (
            <NumberInput key={label} label={label} value={value[i] ?? 0} step={0.05} min={i % 2 === 0 ? 0 : -3} max={i % 2 === 0 ? 1 : 4}
              onChange={(v) => {
                const next: Mutable = [...value];
                next[i] = v;
                onChange(next, `easing${i}`);
              }} />
          ))}
        </div>
      </Advanced>
    </>
  );
}
