import { AlignCenter, AlignCenterHorizontal, AlignCenterVertical, AlignLeft, AlignRight, AArrowDown, AArrowUp, Bold, Copy, Group, Sparkles, Trash2, Ungroup } from "lucide-react";
import { Popover } from "radix-ui";
import { useEffect, useRef } from "react";
import { useStore } from "zustand";
import { alignSelection, deleteSelection, duplicateSelection, groupSelection, ungroupSelection, updateSelection } from "@/editor/actions";
import { animationPreview } from "@/editor/animationPreview";
import type { CanvasController } from "@/editor/CanvasController";
import { sealHistory } from "@/editor/documentStore";
import { updateSettings } from "@/editor/settings";
import { boundsOf, clamp } from "@/engine/geometry";
import { canGroup, canUngroup } from "@/engine/groups";
import type { SceneNode, TextNode } from "@/engine/model";
import { selectionFrame } from "@/engine/transform";
import { useDocumentState, useEditor, useSelectedNodes, useSlide, useT } from "../hooks";
import { Button, IconButton } from "../primitives/Button";
import { menuContent } from "../primitives/menu";

const SIZES = [12, 16, 20, 24, 28, 32, 36, 40, 48, 56, 64, 72, 80, 96, 112, 128, 144, 160, 192, 224, 256, 320, 400, 500, 640, 800, 1000, 1400, 2000];
const COLORS = ["#202020", "#625D72", "#FFFFFF", "#DDD2FA", "#BCEBFA", "#E7BCF7", "#8068F5", "#3B2F66", "#FF5798", "#FFDE45", "#2BB3A3", "#2F6FED"];
const HEIGHT = 48;
/** Leaves room for the rotation handle. */
const ABOVE = 48;
const BELOW = 18;

const resizeText = (up: boolean) =>
  updateSelection("hStyle", (n) => {
    if (n.type !== "text") return n;
    const { fontSize } = n.style;
    const next = up ? SIZES.find((s) => s > fontSize + 0.01) : SIZES.findLast((s) => s < fontSize - 0.01);
    return next === undefined ? n : { ...n, style: { ...n.style, fontSize: next } };
  });
const styleText = (style: Partial<TextNode["style"]>) => updateSelection("hStyle", (n) => (n.type === "text" ? { ...n, style: { ...n.style, ...style } } : n));

function colorOf(n: SceneNode): string | null {
  if (n.type === "text") return n.style.color;
  if (n.type === "image") return null;
  if (n.shape === "line") return n.stroke?.color ?? null;
  return n.fill?.type === "solid" ? n.fill.color : (n.fill?.stops[0]?.color ?? "#FFFFFF");
}
const setColor = (color: string) =>
  updateSelection("hStyle", (n) => {
    if (n.type === "text") return { ...n, style: { ...n.style, color } };
    if (n.type === "image") return n;
    if (n.shape === "line") return { ...n, stroke: { opacity: 1, width: 6, ...n.stroke, color } };
    return { ...n, fill: { type: "solid", color, opacity: n.fill?.opacity ?? 1 } };
  }, "bar-color");

/** The most frequent actions, right next to what they change. */
export function SelectionBar({ controller, insets }: { controller: CanvasController; insets: { left: number; right: number; bottom: number } }) {
  const t = useT();
  const nodes = useSelectedNodes();
  const slide = useSlide();
  const ids = nodes.map((n) => n.id);
  const bar = useRef<HTMLDivElement>(null);
  const idle = useEditor((s) => s.editing === null && s.tool === "select" && s.presenting === null);
  const dragging = useDocumentState((s) => s.preview !== null);
  const previewing = useStore(animationPreview, (s) => s.poses !== null);
  const visible = idle && !dragging && !previewing && nodes.length > 0 && nodes.every((n) => !n.locked);
  const { left, right, bottom } = insets;

  // Moves with the canvas without rendering React.
  useEffect(() => {
    const element = bar.current;
    const frame = selectionFrame(nodes);
    if (!visible || !element || !frame) return;
    const box = boundsOf(frame);
    return controller.onViewport(({ x, y, zoom }) => {
      const area = element.offsetParent;
      if (!area) return;
      const half = element.offsetWidth / 2;
      const top = y + box.y * zoom - ABOVE - HEIGHT;
      const below = y + (box.y + box.height) * zoom + BELOW;
      const limit = area.clientHeight - bottom - HEIGHT;
      const place = top >= 8 ? Math.min(top, limit) : below <= limit ? below : 8;
      const centre = clamp(x + (box.x + box.width / 2) * zoom, left + half + 8, Math.max(left + half + 8, area.clientWidth - right - half - 8));
      element.style.transform = `translate(${Math.round(centre - half)}px, ${Math.round(place)}px)`;
    });
  }, [visible, nodes, controller, left, right, bottom]);

  if (!visible) return null;
  const text = nodes.every((n) => n.type === "text") ? (nodes[0] as TextNode) : null;
  const color = nodes.map(colorOf).find((c) => c !== null) ?? null;
  const bold = text !== null && text.style.fontWeight >= 600;
  const divider = <span aria-hidden className="mx-0.5 h-5 w-px bg-line" />;
  return (
    <div ref={bar} role="toolbar" aria-label={t("selectionBar")} className="glass absolute top-0 left-0 z-10 flex h-12 items-center gap-0.5 rounded-[16px] px-1.5">
      {color && (
        <Popover.Root onOpenChange={sealHistory}>
          <Popover.Trigger asChild>
            <Button size="icon" aria-label={t("color")} title={t("color")}><span className="size-5 rounded-full border border-line shadow-sm" style={{ background: color }} /></Button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content side="top" sideOffset={10} className={`${menuContent} p-3`} onCloseAutoFocus={(e) => e.preventDefault()}>
              <div className="grid grid-cols-6 gap-2">
                {COLORS.map((c) => (
                  <Popover.Close key={c} aria-label={c} aria-pressed={c === color} onClick={() => setColor(c)}
                    className="size-8 rounded-full border border-line transition-transform hover:scale-110 aria-pressed:ring-2 aria-pressed:ring-selection aria-pressed:ring-offset-2" style={{ background: c }} />
                ))}
              </div>
              <label className="relative mt-3 flex h-9 items-center justify-center rounded-control bg-field transition-colors hover:bg-hover">
                {t("customColor")}
                <input type="color" aria-label={t("customColor")} value={color.toLowerCase()} onChange={(e) => setColor(e.target.value.toUpperCase())} className="absolute inset-0 size-full cursor-pointer opacity-0" />
              </label>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      )}
      {text && (
        <>
          <IconButton side="top" icon={AArrowDown} label={t("fontSmaller")} onClick={() => resizeText(false)} />
          <span className="w-8 text-center text-xs tabular-nums">{Math.round(text.style.fontSize)}</span>
          <IconButton side="top" icon={AArrowUp} label={t("fontLarger")} onClick={() => resizeText(true)} />
          <IconButton side="top" icon={Bold} label={t("toggleBold")} active={bold} onClick={() => styleText({ fontWeight: bold ? 400 : 700 })} />
          {divider}
          <IconButton side="top" icon={AlignLeft} label={t("alignLeft")} active={text.style.align === "left"} onClick={() => styleText({ align: "left" })} />
          <IconButton side="top" icon={AlignCenter} label={t("alignCenter")} active={text.style.align === "center"} onClick={() => styleText({ align: "center" })} />
          <IconButton side="top" icon={AlignRight} label={t("alignRight")} active={text.style.align === "right"} onClick={() => styleText({ align: "right" })} />
        </>
      )}
      {!text && (
        <>
          <IconButton side="top" icon={AlignCenterVertical} label={t("alignCenter")} onClick={() => alignSelection("center")} />
          <IconButton side="top" icon={AlignCenterHorizontal} label={t("alignMiddle")} onClick={() => alignSelection("middle")} />
        </>
      )}
      {slide && canGroup(slide.nodes, ids) && <IconButton side="top" icon={Group} label={t("group")} shortcut="Ctrl+G" onClick={groupSelection} />}
      {slide && canUngroup(slide.nodes, ids) && <IconButton side="top" icon={Ungroup} label={t("ungroup")} shortcut="Ctrl+Shift+G" onClick={ungroupSelection} />}
      {divider}
      <IconButton side="top" icon={Sparkles} label={t("animateSelection")} onClick={() => updateSettings({ rightTab: "motion", rightOpen: true })} />
      <IconButton side="top" icon={Copy} label={t("duplicate")} shortcut="Ctrl+D" onClick={duplicateSelection} />
      <IconButton side="top" icon={Trash2} label={t("delete")} shortcut="Delete" onClick={deleteSelection} />
    </div>
  );
}
