import { editPoints } from "@/editor/pathTools";
import { openCrop } from "@/editor/pictureActions";
import { breakUpSvg } from "@/editor/svgActions";
import { strokeWidthOf } from "@/engine/path";
import { AlignVerticalJustifyCenter, AlignVerticalJustifyEnd, AlignVerticalJustifyStart, Bold, Italic, List, ListOrdered, Minus, Underline } from "lucide-react";
import { useState } from "react";
import { isBold, styleText as setText, toggleText, updateBackground, updatePattern, updateSelection } from "@/editor/actions";
import { textStyleOf } from "@/editor/editorStore";
import { changeSelectedCells, changeTable } from "@/editor/tableActions";
import { cellOf } from "@/engine/table";
import { changeChart, openChartData } from "@/editor/chartActions";
import { isRound, parseNumber } from "@/engine/chart";
import { composeSlide } from "@/engine/masters";
import { isMediaNode } from "@/engine/media";
import { CHART_KINDS, LEGEND_PLACES, PATTERN_TYPES, VALIGNS, type ChartNode, type TableNode, type CornerRadii, type PathNode, type ImageNode, type ListType, type Paint, type SceneNode, type ShapeNode, type Slide, type SlidePattern, type TextStyle, type VideoNode } from "@/engine/model";
import type { MessageKey } from "@/i18n/messages";
import { CHART_ICONS, setChartKind } from "../editor/ChartTools";
import { useCells } from "../editor/TableTools";
import { useDocument, useEditor, useSelectedNodes, useSlide, useT } from "../hooks";
import { Button } from "../primitives/Button";
import { ColorRow, NumberInput, Row, Segmented, SliderRow } from "../primitives/Fields";
import { MediaSections } from "./MediaSections";
import { Corners, setCorners } from "./Corners";
import { BlendRow, BlurEditor, ShadowEditor, TextBackgroundEditor, TextOutlineEditor } from "./Effects";
import { PaintEditor } from "./PaintEditor";
import { InstanceSection, MasterSection, StackSection } from "./Reuse";
import { Advanced, Section } from "./Section";

const TEXT_PRESETS: { label: MessageKey; style: Partial<TextStyle> }[] = [
  { label: "styleTitle", style: { fontSize: 128, fontWeight: 700, lineHeight: 1.2, letterSpacing: -2 } },
  { label: "styleHeading", style: { fontSize: 72, fontWeight: 600, lineHeight: 1.3, letterSpacing: -1 } },
  { label: "styleBody", style: { fontSize: 40, fontWeight: 400, lineHeight: 1.6, letterSpacing: 0 } },
  { label: "styleCaption", style: { fontSize: 26, fontWeight: 400, lineHeight: 1.5, letterSpacing: 0 } },
];

const TOGGLES = [["bold", Bold, "toggleBold"], ["italic", Italic, "toggleItalic"], ["underline", Underline, "toggleUnderline"]] as const;

const isType = <T extends SceneNode["type"]>(type: T) => (n: SceneNode): n is Extract<SceneNode, { type: T }> => n.type === type;

type Drawn = ShapeNode | PathNode;
const setShape = (change: <T extends Drawn>(n: T) => T, key?: string) => updateSelection("hStyle", (n) => (n.type === "shape" || n.type === "path" ? change(n) : n), key);
const setFit = (fit: ImageNode["fit"]) => updateSelection("hStyle", (n) => (n.type === "image" || n.type === "video" ? { ...n, fit } : n));

const VALIGN_LABELS = { top: "alignTop", middle: "alignMiddle", bottom: "alignBottom" } as const;
const VALIGN_ICONS = { top: AlignVerticalJustifyStart, middle: AlignVerticalJustifyCenter, bottom: AlignVerticalJustifyEnd } as const;

function TableSections({ node }: { node: TableNode }) {
  const t = useT();
  const range = useCells(node);
  const first = range && cellOf(node, { row: range.top, column: range.left });
  const { header, border } = node;
  const set = (change: Partial<TableNode>, key?: string) => changeTable((n) => ({ ...n, ...change }), "hStyle", key ?? null);
  const setHeader = (change: Partial<TableNode["header"]>, key?: string) => changeTable((n) => ({ ...n, header: { ...n.header, ...change } }), "hStyle", key ?? null);
  const toggle = (label: MessageKey, active: boolean, onClick: () => void) => (
    <Button variant="soft" className="px-2 data-[active=true]:bg-active data-[active=true]:text-accent-ink" aria-pressed={active} data-active={active} onClick={onClick}>{t(label)}</Button>
  );
  const fill = first ? first.fill : node.fill;
  return (
    <>
      <Section title={t("table")}>
        <p className="text-xs leading-relaxed text-ink-soft">{t("cellsHint")}</p>
        <div role="group" aria-label={t("tableHeader")} className="grid grid-cols-2 gap-1.5">
          {toggle("headerRow", header.row, () => setHeader({ row: !header.row }))}
          {toggle("headerColumn", header.column, () => setHeader({ column: !header.column }))}
        </div>
        {(header.row || header.column) && (
          <>
            <ColorRow label={t("headerFill")} value={header.fill} onChange={(c) => setHeader({ fill: c }, "header-fill")} />
            <ColorRow label={t("headerColor")} value={header.color} onChange={(c) => setHeader({ color: c }, "header-color")} />
          </>
        )}
        {toggle("stripes", node.stripe !== null, () => set({ stripe: node.stripe === null ? "#F0ECFB" : null }))}
        {node.stripe !== null && <ColorRow label={t("color")} value={node.stripe} onChange={(stripe) => set({ stripe }, "stripe")} />}
      </Section>
      <Section title={t(first ? "cellFill" : "tableFill")}>
        <Segmented label={t(first ? "cellFill" : "tableFill")} value={fill === null ? "none" : "solid"}
          onChange={(v) => (first ? changeSelectedCells({ fill: v === "none" ? null : "#DDD2FA" }) : set({ fill: v === "none" ? null : "#FFFFFF" }))}
          options={[{ value: "none", label: t("none") }, { value: "solid", label: t("solid") }]} />
        {fill !== null && <ColorRow label={t("color")} value={fill} onChange={(c) => (first ? changeSelectedCells({ fill: c }, "cell-fill") : set({ fill: c }, "table-fill"))} />}
        <Row label={t("valignLabel")}>
          <Segmented label={t("valignLabel")} value={first?.valign ?? node.valign} onChange={(valign) => (first ? changeSelectedCells({ valign }) : set({ valign }))}
            options={VALIGNS.map((value) => {
              const Icon = VALIGN_ICONS[value];
              return { value, label: <Icon aria-hidden />, title: t(VALIGN_LABELS[value]) };
            })} />
        </Row>
        <SliderRow label={t("padding")} value={node.padding} max={80} onChange={(v) => set({ padding: Math.min(500, v) }, "table-padding")} />
      </Section>
      <Section title={t("borders")}>
        <SliderRow label={t("strokeWidth")} value={border?.width ?? 0} max={20} onChange={(v) => set({ border: v <= 0 ? null : { color: "#B9B2CC", opacity: 1, ...border, width: Math.min(500, v) } }, "border-width")} />
        {border && <ColorRow label={t("color")} value={border.color} onChange={(c) => set({ border: { ...border, color: c } }, "border-color")} />}
      </Section>
    </>
  );
}

const LEGENDS = { none: "none", top: "legendTop", right: "legendRight", bottom: "legendBottom" } as const;

/** An end of the axis. Left empty, it follows the values. */
function AxisEnd({ label, value, onChange }: { label: string; value: number | null; onChange: (value: number | null) => void }) {
  const t = useT();
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <label className="grid gap-1 text-xs text-ink-soft">
      {label}
      <input aria-label={label} inputMode="decimal" placeholder={t("automatic")} value={draft ?? value ?? ""} onChange={(e) => setDraft(e.target.value)}
        onBlur={(e) => { if (draft !== null) onChange(parseNumber(e.target.value)); setDraft(null); }}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) e.currentTarget.blur(); }}
        className="h-8 w-full min-w-0 rounded-[9px] bg-field px-2.5 text-sm text-ink tabular-nums outline-none transition-colors select-text hover:bg-hover focus:ring-2 focus:ring-selection" />
    </label>
  );
}

function ChartSections({ node }: { node: ChartNode }) {
  const t = useT();
  const round = isRound(node.kind);
  const set = (change: Partial<ChartNode>) => changeChart((n) => ({ ...n, ...change }));
  const toggle = (label: MessageKey, active: boolean, onClick: () => void) => (
    <Button variant="soft" className="px-2 data-[active=true]:bg-active data-[active=true]:text-accent-ink" aria-pressed={active} data-active={active} onClick={onClick}>{t(label)}</Button>
  );
  return (
    <Section title={t("chart")}>
      <div role="group" aria-label={t("chartKind")} className="grid grid-cols-3 gap-1.5">
        {CHART_KINDS.map((kind) => {
          const { icon: Icon, label } = CHART_ICONS[kind];
          return <Button key={kind} variant="soft" className="h-14 flex-col gap-1 px-1 text-xs data-[active=true]:bg-active data-[active=true]:text-accent-ink" aria-pressed={kind === node.kind} data-active={kind === node.kind} onClick={() => setChartKind(kind)}><Icon aria-hidden />{t(label)}</Button>;
        })}
      </div>
      <Button variant="soft" onClick={() => openChartData(node.id)}>{t("chartEditData")}</Button>
      {round && node.series.length > 1 && <p className="text-xs leading-relaxed text-ink-soft">{t("chartFirstSeries")}</p>}
      <div className="grid grid-cols-2 gap-1.5">
        {toggle("chartLabels", node.labels, () => set({ labels: !node.labels }))}
        {!round && toggle("chartAxis", node.axis, () => set({ axis: !node.axis }))}
        {!round && node.kind !== "line" && toggle("chartStacked", node.stacked, () => set({ stacked: !node.stacked }))}
      </div>
      <Row label={t("legend")}>
        <Segmented label={t("legend")} value={node.legend} onChange={(legend) => set({ legend })} options={LEGEND_PLACES.map((value) => ({ value, label: t(LEGENDS[value]) }))} />
      </Row>
      {!round && (
        <Advanced>
          <div className="grid grid-cols-2 gap-1.5">
            <AxisEnd label={t("axisMin")} value={node.min} onChange={(min) => set({ min })} />
            <AxisEnd label={t("axisMax")} value={node.max} onChange={(max) => set({ max })} />
          </div>
        </Advanced>
      )}
    </Section>
  );
}

function TextSection({ style, presets, flowing }: { style: TextStyle; presets: boolean; flowing: boolean }) {
  const t = useT();
  return (
    <div data-text-tools>
    <Section title={t("text")}>
      {presets && <div role="group" aria-label={t("quick")} className="grid grid-cols-2 gap-1.5">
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
      </div>}
      <div role="group" aria-label={t("letters")} className="grid grid-cols-3 gap-1.5">
        {TOGGLES.map(([id, Icon, label]) => {
          const active = id === "bold" ? isBold(style) : style[id];
          return <Button key={id} variant="soft" className="px-2 data-[active=true]:bg-active data-[active=true]:text-accent-ink" aria-label={t(label)} title={t(label)} aria-pressed={active} data-active={active} onClick={() => toggleText(id)}><Icon aria-hidden /></Button>;
        })}
      </div>
      {flowing && <Row label={t("list")}>
        <Segmented<ListType>
          label={t("list")}
          value={style.list}
          onChange={(list) => setText({ list })}
          options={[
            { value: "none", label: <Minus aria-hidden />, title: t("none") },
            { value: "bullet", label: <List aria-hidden />, title: t("listBullet") },
            { value: "number", label: <ListOrdered aria-hidden />, title: t("listNumber") },
          ]}
        />
      </Row>}
      <Advanced>
        <SliderRow label={t("fontWeight")} value={style.fontWeight} min={100} max={900} step={100} onChange={(v) => setText({ fontWeight: Math.min(900, Math.round(v)) }, "weight")} />
        <ColorRow label={t("color")} value={style.color} onChange={(color) => setText({ color }, "color")} />
        {flowing && <SliderRow label={t("lineHeight")} value={style.lineHeight} min={0.8} max={3} step={0.05} onChange={(v) => setText({ lineHeight: Math.min(5, v) }, "line")} />}
        {flowing && <SliderRow label={t("letterSpacing")} value={style.letterSpacing} min={-20} max={60} step={0.5} onChange={(v) => setText({ letterSpacing: Math.min(500, v) }, "letter")} />}
      </Advanced>
    </Section>
    </div>
  );
}

function CornerSection({ node }: { node: ShapeNode | ImageNode | VideoNode }) {
  const t = useT();
  return (
    <Section title={t("cornerRadius")}>
      <Corners node={node} />
      <Advanced>
        <div className="grid grid-cols-4 gap-1.5">
          {(["cornerTL", "cornerTR", "cornerBR", "cornerBL"] as const).map((key, i) => (
            <label key={key} className="grid gap-1 text-xs text-ink-soft">
              {t(key)}
              <NumberInput label={t(key)} min={0} value={node.cornerRadii[i] ?? 0} onChange={(r) => setCorners((n) => n.cornerRadii.with(i, r) as CornerRadii, key)} />
            </label>
          ))}
        </div>
      </Advanced>
    </Section>
  );
}

function ShapeSections({ node, alone }: { node: Drawn; alone: boolean }) {
  const t = useT();
  const stroke = node.stroke ?? { color: "#202020", opacity: 1, width: 0 };
  const relative = node.type === "path" && node.scaleStroke;
  const resize = () => updateSelection("hStyle", (n) => {
    if (n.type !== "path") return n;
    const side = Math.min(n.width, n.height);
    if (n.scaleStroke) return { ...n, scaleStroke: false, stroke: n.stroke && { ...n.stroke, width: strokeWidthOf(n) } };
    return side > 0 ? { ...n, scaleStroke: true, stroke: n.stroke && { ...n.stroke, width: Math.min(500, (n.stroke.width / side) * 100) } } : n;
  });
  return (
    <>
      {(node.type === "path" || node.shape !== "line") && (
        <Section title={t("fill")}>
          <PaintEditor optional paint={node.fill} onChange={(fill, key) => setShape((n) => ({ ...n, fill }), key && `fill-${key}`)} />
        </Section>
      )}
      <Section title={t("stroke")}>
        <SliderRow
          label={t("strokeWidth")}
          value={Math.round(stroke.width * 10) / 10}
          max={relative ? 25 : 60}
          step={relative ? 0.5 : 1}
          {...(relative && { suffix: "%" })}
          onChange={(v) => setShape((n) => ({ ...n, stroke: v <= 0 ? null : { ...stroke, width: Math.min(500, v) } }), "stroke-width")}
        />
        {node.stroke && (
          <>
            <ColorRow label={t("color")} value={stroke.color} onChange={(color) => setShape((n) => ({ ...n, stroke: { ...stroke, color } }), "stroke-color")} />
            <Advanced>
              <SliderRow label={t("opacity")} value={stroke.opacity * 100} suffix="%" onChange={(v) => setShape((n) => ({ ...n, stroke: { ...stroke, opacity: Math.min(1, v / 100) } }), "stroke-opacity")} />
              {node.type === "path" && <Button variant="soft" className="data-[active=true]:bg-active data-[active=true]:text-accent-ink" aria-pressed={relative} data-active={relative} onClick={resize}>{t("scaleStroke")}</Button>}
            </Advanced>
          </>
        )}
      </Section>
      {node.type === "shape" && node.shape === "rectangle" && <CornerSection node={node} />}
      {alone && <Section title={t("editPoints")} hideTitle><Button variant="soft" onClick={editPoints}>{t("editPoints")}</Button></Section>}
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
  const cells = useEditor((s) => s.cells);
  const selection = useEditor((s) => s.selection);
  const [first] = nodes;
  const doc = useDocument();
  if (!slide) return null;
  if (!first) {
    const shown = doc ? composeSlide(doc, slide) : slide;
    return (
      <>
        {doc && <MasterSection doc={doc} slide={slide} />}
        <Section title={t("background")}>
          <PaintEditor paint={shown.background} onChange={(paint, key) => paint && updateBackground(paint, key ?? null)} />
        </Section>
        <PatternSection slide={shown} />
      </>
    );
  }
  const text = nodes.find(isType("text"));
  const table = nodes.find(isType("table"));
  const chart = nodes.find(isType("chart"));
  const styled = text ?? table ?? chart;
  const style = styled ? textStyleOf(styled, { cells, selection }) : null;
  const shape = nodes.find(isType("shape")) ?? nodes.find(isType("path"));
  const slideAsset = first.type === "image" ? doc?.assets[first.assetId] : undefined;
  const image: ImageNode | VideoNode | undefined = nodes.find(isType("image")) ?? nodes.find(isType("video"));
  return (
    <>
      {nodes.length > 1 && <p className="px-4 pb-2 text-ink-soft">{t("selectedCount", { n: nodes.length })}</p>}
      {doc && <InstanceSection doc={doc} slide={slide} />}
      <StackSection slide={slide} />
      {table && nodes.length === 1 && <TableSections node={table} />}
      {chart && nodes.length === 1 && <ChartSections node={chart} />}
      {nodes.length === 1 && isMediaNode(first) && <MediaSections node={first} />}
      {style && <TextSection style={style} presets={text !== undefined} flowing={text !== undefined || table !== undefined} />}
      {text && <Section title={t("textBackground")}><TextBackgroundEditor node={text} /></Section>}
      {shape && <ShapeSections node={shape} alone={nodes.length === 1} />}
      {image && (
        <>
          <Section title={t("imageFit")}>
            <Segmented<ImageNode["fit"]>
              label={t("imageFit")}
              value={image.fit}
              onChange={setFit}
              options={[{ value: "cover", label: t("fitCover"), title: t("fitCover") }, { value: "contain", label: t("fitContain"), title: t("fitContain") }, { value: "fill", label: t("fitFill"), title: t("fitFill") }]}
            />
            {nodes.length === 1 && <Button variant="soft" onClick={openCrop}>{t("crop")}</Button>}
            {nodes.length === 1 && slideAsset?.mime === "image/svg+xml" && <Button variant="soft" onClick={breakUpSvg}>{t("breakUp")}</Button>}
          </Section>
          {!shape && <CornerSection node={image} />}
        </>
      )}
      <Section title={t("shadow")}><ShadowEditor node={first} /></Section>
      <Section title={t("blur")}><BlurEditor node={first} /></Section>
      {text && <Section title={t("textOutline")}><TextOutlineEditor node={text} /></Section>}
      <Section title={t("opacity")} hideTitle>
        <SliderRow label={t("opacity")} value={first.opacity * 100} suffix="%" onChange={(v) => updateSelection("hStyle", (n) => ({ ...n, opacity: Math.min(1, v / 100) }), "opacity")} />
        <BlendRow node={first} />
      </Section>
    </>
  );
}
