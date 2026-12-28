import { Maximize, Minus, Plus } from "lucide-react";
import type { CanvasController } from "@/editor/CanvasController";
import { useEditor, useT } from "../hooks";
import { IconButton } from "../primitives/Button";

export function ZoomControl({ controller }: { controller: CanvasController | null }) {
  const t = useT();
  const zoom = useEditor((s) => Math.round(s.zoom * 100));
  return (
    <div className="glass flex items-center rounded-[14px] p-1">
      <IconButton side="top" size="small" icon={Minus} label={t("zoomOut")} shortcut="Ctrl+-" onClick={() => controller?.zoomBy(0.8)} />
      <span className="w-11 text-center text-xs tabular-nums">{zoom}%</span>
      <IconButton side="top" size="small" icon={Plus} label={t("zoomIn")} shortcut="Ctrl++" onClick={() => controller?.zoomBy(1.25)} />
      <IconButton side="top" size="small" icon={Maximize} label={t("zoomFit")} shortcut="Ctrl+0" onClick={() => controller?.fit()} />
    </div>
  );
}
