import { AlignCenter, AlignLeft, AlignRight } from "lucide-react";
import { updateBackground, updatePattern, updateSelection } from "@/editor/actions";
import { PATTERN_TYPES, type CornerRadii, type ImageNode, type Paint, type SceneNode, type ShapeNode, type Slide, type SlidePattern, type TextNode, type TextStyle } from "@/engine/model";
import type { MessageKey } from "@/i18n/messages";
import { useSelectedNodes, useSlide, useT } from "../hooks";
import { ColorRow, NumberInput, Row, Segmented, SliderRow } from "../primitives/Fields";
import { PaintEditor } from "./PaintEditor";
import { Advanced, Section } from "./Section";

const TEXT_PRESETS: { label: MessageKey; style: Partial<TextStyle> }[] = [
  { label: "styleTitle", style: { fontSize: 128, fontWeight: 700, lineHeight: 1.2, letterSpacing: -2 } },
  { label: "styleHeading", style: { fontSize: 72, fontWeight: 600, lineHeight: 1.3, letterSpacing: -1 } },
  { label: "styleBody", style: { fontSize: 40, fontWeight: 400, lineHeight: 1.6, letterSpacing: 0 } },
  { label: "styleCaption", style: { fontSize: 26, fontWeight: 400, lineHeight: 1.5, letterSpacing: 0 } },
];

const isType = <T extends SceneNode["type"]>(type: T) => (n: SceneNode): n is Extract<SceneNode, { type: T }> => n.type === type;

const setText = (style: Partial<TextStyle>, key?: string) =>
  updateSelection("hStyle", (n) => (n.type === "text" ? { ...n, style: { ...n.style, ...style } } : n), key);
const setShape = (change: (n: ShapeNode) => ShapeNode, key?: string) => updateSelection("hStyle", (n) => (n.type === "shape" ? change(n) : n), key);
const setImage = (change: (n: ImageNode) => ImageNode) => updateSelection("hStyle", (n) => (n.type === "image" ? change(n) : n));

function TextSection({ node }: { node: TextNode }) {
  const t = useT();
  const { style } = node;
  return (
    <Section title={t("text")}>
      <div role="group" aria-label={t("quick")} className="grid grid-cols-2 gap-1.5">
        {TEXT_PRESETS.map((p) => (
          <button
            key={p.label}
            type="button"
            onClick={() => setText(p.style)}
            className="h-11 rounded-control bg-field px-3 text-left transition-colors hover:bg-hover"
            style={{ fontSize: 11 + Math.sqrt(p.style.fontSize ?? 0) * 0.6, fontWeight: p.style.fontWeight }}
          >
            {t(p.label)}
          </button>
        ))}
      </div>
      <SliderRow label={t("fontSize")} value={style.fontSize} min={8} max={240} onChange={(fontSize) => setText({ fontSize: Math.min(2000, fontSize) }, "size")} />
      <SliderRow label={t("fontWeight")} value={style.fontWeight} min={100} max={900} step={100} onChange={(v) => setText({ fontWeight: Math.min(900, Math.round(v)) }, "weight")} />
      <ColorRow label={t("color")} value={style.color} onChange={(color) => setText({ color }, "color")} />
      <Segmented<TextStyle["align"]>
        label={t("arrange")}
        value={style.align}
        onChange={(align) => setText({ align })}
        options={[
          { value: "left", label: <AlignLeft aria-hidden />, title: t("alignLeft") },
          { value: "center", label: <AlignCenter aria-hidden />, title: t("alignCenter") },
          { value: "right", label: <AlignRight aria-hidden />, title: t("alignRight") },
        ]}
      />
      <Advanced>
        <SliderRow label={t("lineHeight")} value={style.lineHeight} min={0.8} max={3} step={0.05} onChange={(v) => setText({ lineHeight: Math.min(5, v) }, "line")} />
        <SliderRow label={t("letterSpacing")} value={style.letterSpacing} min={-20} max={60} step={0.5} onChange={(v) => setText({ letterSpacing: Math.min(500, v) }, "letter")} />
      </Advanced>
    </Section>
  );
}

function CornerSection({ node }: { node: ShapeNode | ImageNode }) {
  const t = useT();
  const limit = Math.max(1, Math.round(Math.min(node.width, node.height) / 2));
  const set = (cornerRadii: CornerRadii, key: string) =>
    updateSelection("hStyle", (n) => (n.type === "image" || (n.type === "shape" && n.shape === "rectangle") ? { ...n, cornerRadii } : n), key);
  return (
    <Section title={t("cornerRadius")} hideTitle>
      <SliderRow label={t("cornerRadius")} value={node.cornerRadii[0]} max={limit} onChange={(r) => set([r, r, r, r], "radius")} />
      <Advanced>
        <div className="grid grid-cols-4 gap-1.5">
          {(["cornerTL", "cornerTR", "cornerBR", "cornerBL"] as const).map((key, i) => (
            <label key={key} className="grid gap-1 text-xs text-ink-soft">
              {t(key)}
              <NumberInput label={t(key)} min={0} value={node.cornerRadii[i] ?? 0} onChange={(r) => set(node.cornerRadii.with(i, r) as CornerRadii, key)} />
            </label>
          ))}
        </div>
      </Advanced>
    </Section>
  );
}

function ShapeSections({ node }: { node: ShapeNode }) {
  const t = useT();
  const stroke = node.stroke ?? { color: "#202020", opacity: 1, width: 0 };
  return (
    <>
      {node.shape !== "line" && (
        <Section title={t("fill")}>
          <PaintEditor optional paint={node.fill} onChange={(fill, key) => setShape((n) => ({ ...n, fill }), key && `fill-${key}`)} />
        </Section>
      )}
      <Section title={t("stroke")}>
        <SliderRow
          label={t("strokeWidth")}
          value={stroke.width}
          max={60}
          onChange={(v) => setShape((n) => ({ ...n, stroke: v <= 0 ? null : { ...stroke, width: Math.min(500, v) } }), "stroke-width")}
        />
        {node.stroke && (
          <>
            <ColorRow label={t("color")} value={stroke.color} onChange={(color) => setShape((n) => ({ ...n, stroke: { ...stroke, color } }), "stroke-color")} />
            <Advanced>
              <SliderRow label={t("opacity")} value={stroke.opacity * 100} suffix="%" onChange={(v) => setShape((n) => ({ ...n, stroke: { ...stroke, opacity: Math.min(1, v / 100) } }), "stroke-opacity")} />
            </Advanced>
          </>
        )}
      </Section>
      {node.shape === "rectangle" && <CornerSection node={node} />}
    </>
  );
}

const PATTERN_LABELS: Record<SlidePattern["type"], MessageKey> = { none: "patternNone", dots: "patternDots", grid: "patternGrid" };

function isDark(paint: Paint): boolean {
  const color = paint.type === "solid" ? paint.color : (paint.stops[0]?.color ?? "#FFFFFF");
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => Number.parseInt(color.slice(i, i + 2), 16));
  return r * 0.299 + g * 0.587 + b * 0.114 < 128;
}

function PatternSection({ slide: { pattern, background } }: { slide: Slide }) {
  const t = useT();
  // Black on black would look as if nothing had happened.
  const choose = (type: SlidePattern["type"]) => updatePattern({ type, ...(pattern.type === "none" && { color: isDark(background) ? "#FFFFFF" : "#202020" }) });
  return (
    <Section title={t("pattern")}>
      <Segmented label={t("pattern")} value={pattern.type} onChange={choose} options={PATTERN_TYPES.map((type) => ({ value: type, label: t(PATTERN_LABELS[type]) }))} />
      {pattern.type !== "none" && (
        <>
          <SliderRow label={t("patternSpacing")} value={pattern.spacing} min={8} max={200} onChange={(v) => updatePattern({ spacing: Math.min(1000, Math.max(8, v)) }, "pattern-spacing")} />
          <ColorRow label={t("color")} value={pattern.color} onChange={(color) => updatePattern({ color }, "pattern-color")} />
          <SliderRow label={t("opacity")} value={pattern.opacity * 100} suffix="%" onChange={(v) => updatePattern({ opacity: Math.min(1, v / 100) }, "pattern-opacity")} />
        </>
      )}
    </Section>
  );
}

/** Shows only what applies to the selection. Each section goes from presets to exact values. */
export function DesignPanel() {
  const t = useT();
  const slide = useSlide();
  const nodes = useSelectedNodes();
  const [first] = nodes;
  if (!slide) return null;
  if (!first) {
    return (
      <>
        <Section title={t("background")}>
          <PaintEditor paint={slide.background} onChange={(paint, key) => paint && updateBackground(paint, key ?? null)} />
        </Section>
        <PatternSection slide={slide} />
      </>
    );
  }
  const text = nodes.find(isType("text"));
  const shape = nodes.find(isType("shape"));
  const image = nodes.find(isType("image"));
  return (
    <>
      {nodes.length > 1 && <p className="px-4 pb-2 text-ink-soft">{t("selectedCount", { n: nodes.length })}</p>}
      {text && <TextSection node={text} />}
      {shape && <ShapeSections node={shape} />}
      {image && (
        <>
          <Section title={t("image")}>
            <Row label={t("imageFit")}>
              <Segmented<ImageNode["fit"]>
                label={t("imageFit")}
                value={image.fit}
                onChange={(fit) => setImage((n) => ({ ...n, fit }))}
                options={[{ value: "cover", label: t("fitCover"), title: t("fitCover") }, { value: "contain", label: t("fitContain"), title: t("fitContain") }, { value: "fill", label: t("fitFill"), title: t("fitFill") }]}
              />
            </Row>
          </Section>
          {!shape && <CornerSection node={image} />}
        </>
      )}
      <Section title={t("opacity")} hideTitle>
        <SliderRow label={t("opacity")} value={first.opacity * 100} suffix="%" onChange={(v) => updateSelection("hStyle", (n) => ({ ...n, opacity: Math.min(1, v / 100) }), "opacity")} />
      </Section>
    </>
  );
}
