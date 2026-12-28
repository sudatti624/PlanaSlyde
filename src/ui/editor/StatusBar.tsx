import { ChevronDown, ChevronUp, Maximize, Minus, PanelLeft, Plus } from "lucide-react";
import type { CanvasController } from "@/editor/CanvasController";
import { updateSettings } from "@/editor/settings";
import { useEditor, useSettings, useSlide, useT } from "../hooks";
import { Button, IconButton } from "../primitives/Button";

/** The edge below the canvas: the notes, and how large the slide is shown. */
export function StatusBar({ controller }: { controller: CanvasController | null }) {
  const t = useT();
  const slide = useSlide();
  const flow = useEditor((s) => s.view === "flow");
  const zoom = useEditor((s) => Math.round(s.zoom * 100));
  const leftOpen = useSettings((s) => s.leftOpen);
  const open = useSettings((s) => s.notesOpen && !s.timelineOpen);
  const Arrow = open ? ChevronDown : ChevronUp;
  return (
    <div className="flex h-10 shrink-0 items-center gap-1 border-t border-line px-3">
      <IconButton side="top" size="small" icon={PanelLeft} active={leftOpen} label={`${t("slides")}: ${t(leftOpen ? "hidePanel" : "showPanel")}`} onClick={() => updateSettings({ leftOpen: !leftOpen })} />
      {!flow && slide && (
        <Button size="small" className="w-auto min-w-0 shrink justify-start px-2 font-normal text-ink-soft" aria-expanded={open} aria-label={`${t("notes")}: ${t(open ? "hidePanel" : "showPanel")}`} onClick={() => updateSettings({ notesOpen: !open, timelineOpen: false })}>
          <Arrow aria-hidden className="shrink-0" />
          <span className="truncate">{(!open && slide.notes.trim().split("\n")[0]) || t("notes")}</span>
        </Button>
      )}
      <div className="ml-auto flex shrink-0 items-center">
        <IconButton side="top" size="small" icon={Minus} label={t("zoomOut")} shortcut="Ctrl+-" onClick={() => controller?.zoomBy(0.8)} />
        <span className="w-11 text-center text-xs tabular-nums">{zoom}%</span>
        <IconButton side="top" size="small" icon={Plus} label={t("zoomIn")} shortcut="Ctrl++" onClick={() => controller?.zoomBy(1.25)} />
        <IconButton side="top" size="small" icon={Maximize} label={t("zoomFit")} shortcut="Ctrl+0" onClick={() => controller?.fit()} />
      </div>
    </div>
  );
}
