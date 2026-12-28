import type { LinearPaint, Paint } from "@/engine/model";
import { useT } from "../hooks";
import { paintCss } from "../paintCss";
import { ColorRow, Segmented, SliderRow } from "../primitives/Fields";
import { Advanced } from "./Section";

const linear = (angle: number, ...colors: string[]): LinearPaint => ({
  type: "linear", angle, opacity: 1, stops: colors.map((color, i) => ({ color, offset: i / (colors.length - 1) })),
});
const flat = (color: string): Paint => ({ type: "solid", color, opacity: 1 });

const PRESETS: Paint[] = [
  flat("#FFFFFF"), flat("#202020"), flat("#DDD2FA"), flat("#BCEBFA"), flat("#E7BCF7"), flat("#FF5798"), flat("#FFDE45"), flat("#8068F5"), flat("#2BB3A3"), flat("#2F6FED"),
  linear(35, "#DDD2FA", "#BCEBFA"), linear(35, "#E7BCF7", "#DDD2FA"), linear(35, "#BCEBFA", "#E7BCF7"), linear(35, "#8068F5", "#FF5798"),
  linear(90, "#FFFFFF", "#DDD2FA"), linear(35, "#FFDE45", "#FF5798"), linear(35, "#8068F5", "#BCEBFA"), linear(90, "#3B2F66", "#202020"),
];

const same = (a: Paint | null, b: Paint) => a !== null && paintCss(a) === paintCss(b);

interface PaintEditorProps {
  paint: Paint | null;
  onChange: (paint: Paint | null, mergeKey?: string) => void;
  /** Whether the paint can be removed. */
  optional?: boolean;
}

export function PaintEditor({ paint, onChange, optional = false }: PaintEditorProps) {
  const t = useT();
  const first = paint?.type === "linear" ? (paint.stops[0]?.color ?? "#DDD2FA") : (paint?.color ?? "#DDD2FA");
  const setType = (type: "none" | "solid" | "linear") => {
    const opacity = paint?.opacity ?? 1;
    if (type === "none") onChange(null);
    if (type === "solid") onChange({ type, color: first, opacity });
    if (type === "linear") onChange({ ...linear(35, first, "#BCEBFA"), opacity });
  };
  const setStop = (index: number, change: Partial<LinearPaint["stops"][number]>, key: string) => {
    if (paint?.type !== "linear") return;
    onChange({ ...paint, stops: paint.stops.map((s, i) => (i === index ? { ...s, ...change } : s)) }, `${key}${index}`);
  };
  return (
    <>
      <div role="group" aria-label={t("quick")} className="grid grid-cols-6 gap-2">
        {PRESETS.map((p) => (
          <button
            key={paintCss(p)}
            type="button"
            aria-label={p.type === "solid" ? p.color : p.stops.map((s) => s.color).join(" – ")}
            aria-pressed={same(paint, p)}
            onClick={() => onChange({ ...p, opacity: paint?.opacity ?? 1 })}
            className="h-9 rounded-lg border border-line transition-transform hover:scale-105 aria-pressed:ring-2 aria-pressed:ring-selection aria-pressed:ring-offset-1"
            style={{ background: paintCss(p) }}
          />
        ))}
      </div>
      <Segmented<"none" | "solid" | "linear">
        label={t("fill")}
        value={paint?.type ?? "none"}
        onChange={setType}
        options={[
          ...(optional ? [{ value: "none" as const, label: t("none") }] : []),
          { value: "solid", label: t("solid") },
          { value: "linear", label: t("gradient") },
        ]}
      />
      {paint?.type === "solid" && <ColorRow label={t("color")} value={paint.color} onChange={(color) => onChange({ ...paint, color }, "color")} />}
      {paint?.type === "linear" && (
        <>
          <ColorRow label={t("colorStart")} value={first} onChange={(color) => setStop(0, { color }, "stop")} />
          <ColorRow label={t("colorEnd")} value={paint.stops.at(-1)?.color ?? first} onChange={(color) => setStop(paint.stops.length - 1, { color }, "stop")} />
          <SliderRow label={t("angle")} value={paint.angle} max={360} suffix="°" onChange={(angle) => onChange({ ...paint, angle }, "angle")} />
        </>
      )}
      {paint && (
        <Advanced>
          <SliderRow label={t("opacity")} value={paint.opacity * 100} suffix="%" onChange={(v) => onChange({ ...paint, opacity: Math.min(1, v / 100) }, "paint-opacity")} />
          {paint.type === "linear" &&
            paint.stops.map((s, i) => (
              <div key={i} className="grid gap-2">
                {i > 0 && i < paint.stops.length - 1 && <ColorRow label={`${t("color")} ${i + 1}`} value={s.color} onChange={(color) => setStop(i, { color }, "stop")} />}
                <SliderRow label={`${t("stop")} ${i + 1}`} value={s.offset * 100} suffix="%" onChange={(v) => setStop(i, { offset: Math.min(1, v / 100) }, "offset")} />
              </div>
            ))}
        </Advanced>
      )}
    </>
  );
}
