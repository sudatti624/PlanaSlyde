import { updateSelection } from "@/editor/actions";
import { presetShadow, SHADOW_PRESETS, shadowPresetOf, type ShadowPreset } from "@/engine/effects";
import type { SceneNode, Shadow, TextBackground, TextNode, TextOutline } from "@/engine/model";
import type { MessageKey } from "@/i18n/messages";
import { useT } from "../hooks";
import { ColorRow, Segmented, SliderRow } from "../primitives/Fields";
import { Advanced } from "./Section";

const LABELS: Record<ShadowPreset, MessageKey> = { soft: "shadowSoft", float: "shadowFloat", hard: "shadowHard", glow: "shadowGlow" };
const SAMPLES: Record<ShadowPreset, string> = {
  soft: "0 2px 5px rgb(32 32 32 / .35)", float: "0 6px 10px rgb(32 32 32 / .45)", hard: "4px 4px 0 #202020", glow: "0 0 9px 1px #8068F5",
};

const setShadow = (change: (n: SceneNode) => Shadow | null, key?: string) => updateSelection("hStyle", (n) => ({ ...n, shadow: change(n) }), key);

export function ShadowPresets({ node }: { node: SceneNode }) {
  const t = useT();
  const active = shadowPresetOf(node);
  const tile = "grid justify-items-center gap-2 rounded-control bg-field px-1 pt-3 pb-1.5 text-xs transition-colors hover:bg-hover aria-pressed:font-medium aria-pressed:ring-2 aria-pressed:ring-selection";
  return (
    <div role="group" aria-label={t("shadow")} className="grid grid-cols-3 gap-1.5">
      <button type="button" aria-pressed={!node.shadow} className={tile} onClick={() => setShadow(() => null)}>
        <span aria-hidden className="h-6 w-8 rounded-md border border-line bg-white" />{t("none")}
      </button>
      {SHADOW_PRESETS.map((p) => (
        <button key={p} type="button" aria-pressed={active === p} className={tile} onClick={() => setShadow((n) => presetShadow(n, p))}>
          <span aria-hidden className="h-6 w-8 rounded-md border border-line bg-white" style={{ boxShadow: SAMPLES[p] }} />{t(LABELS[p])}
        </button>
      ))}
    </div>
  );
}

export function ShadowEditor({ node }: { node: SceneNode }) {
  const t = useT();
  const { shadow } = node;
  const set = (change: Partial<Shadow>, key: string) => shadow && setShadow((n) => ({ ...(n.shadow ?? shadow), ...change }), `shadow-${key}`);
  return (
    <>
      <ShadowPresets node={node} />
      {shadow && (
        <>
          <ColorRow label={t("color")} value={shadow.color} onChange={(color) => set({ color }, "color")} />
          <SliderRow label={t("shadowBlur")} value={shadow.blur} max={120} onChange={(v) => set({ blur: Math.min(200, v) }, "blur")} />
          <SliderRow label={t("opacity")} value={shadow.opacity * 100} suffix="%" onChange={(v) => set({ opacity: Math.min(1, v / 100) }, "opacity")} />
          <Advanced>
            <SliderRow label={t("shadowX")} value={shadow.x} min={-100} max={100} onChange={(v) => set({ x: Math.min(500, v) }, "x")} />
            <SliderRow label={t("shadowY")} value={shadow.y} min={-100} max={100} onChange={(v) => set({ y: Math.min(500, v) }, "y")} />
          </Advanced>
        </>
      )}
    </>
  );
}

/** Colours that keep dark and light text readable. */
export const MARKERS = ["#FFDE45", "#BCEBFA", "#DDD2FA", "#E7BCF7", "#FFC2D9", "#C9F2DC", "#FFFFFF", "#202020", "#8068F5", "#FF5798", "#2BB3A3", "#2F6FED"];

const newBackground = (n: TextNode, color: string): TextBackground => ({ color, opacity: 1, padding: Math.round(n.style.fontSize * 0.2), radius: Math.round(n.style.fontSize * 0.12), fit: "lines" });

export const setTextBackground = (change: Partial<TextBackground> | null, key?: string) =>
  updateSelection("hStyle", (n) => {
    if (n.type !== "text") return n;
    const background = change && { ...(n.style.background ?? newBackground(n, MARKERS[0] ?? "#FFDE45")), ...change };
    return { ...n, style: { ...n.style, background } };
  }, key && `text-background-${key}`);

const setOutline = (change: Partial<TextOutline> | null, key: string) =>
  updateSelection("hStyle", (n) => (n.type === "text"
    ? { ...n, style: { ...n.style, outline: change && { color: "#FFFFFF", width: 0, ...n.style.outline, ...change } } }
    : n), `text-outline-${key}`);

export function TextBackgroundEditor({ node: { style: { background } } }: { node: TextNode }) {
  const t = useT();
  return (
    <>
      <Segmented<"none" | TextBackground["fit"]>
        label={t("textBackground")}
        value={background?.fit ?? "none"}
        onChange={(fit) => setTextBackground(fit === "none" ? null : { fit })}
        options={[{ value: "none", label: t("none") }, { value: "lines", label: t("backgroundLines") }, { value: "box", label: t("backgroundBox") }]}
      />
      {background && (
        <>
          <ColorRow label={t("color")} value={background.color} onChange={(color) => setTextBackground({ color }, "color")} />
          <SliderRow label={t("opacity")} value={background.opacity * 100} suffix="%" onChange={(v) => setTextBackground({ opacity: Math.min(1, v / 100) }, "opacity")} />
          <SliderRow label={t("padding")} value={background.padding} max={120} onChange={(v) => setTextBackground({ padding: Math.min(500, v) }, "padding")} />
          <SliderRow label={t("cornerRadius")} value={background.radius} max={120} onChange={(v) => setTextBackground({ radius: Math.min(1000, v) }, "radius")} />
        </>
      )}
    </>
  );
}

export function TextOutlineEditor({ node: { style: { outline } } }: { node: TextNode }) {
  const t = useT();
  return (
    <>
      <SliderRow label={t("strokeWidth")} value={outline?.width ?? 0} max={40} onChange={(v) => setOutline(v <= 0 ? null : { width: Math.min(200, v) }, "width")} />
      {outline && <ColorRow label={t("color")} value={outline.color} onChange={(color) => setOutline({ color }, "color")} />}
    </>
  );
}
