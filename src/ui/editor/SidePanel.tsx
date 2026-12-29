import { X } from "lucide-react";
import { Tabs } from "radix-ui";
import type { ReactNode } from "react";
import { PANEL_WIDTH } from "@/editor/settings";
import { clamp } from "@/engine/geometry";
import { useT } from "../hooks";
import { IconButton } from "../primitives/Button";
import { cn } from "../primitives/cn";

type Side = keyof typeof PANEL_WIDTH;
interface FrameProps { side: Side; width: number; onWidthChange: (width: number) => void; label?: string; children: ReactNode }

/** A column beside the canvas. The inner edge can be dragged or moved with the arrow keys. */
function Frame({ side, width, onWidthChange, label, children }: FrameProps) {
  const t = useT();
  const { min, max } = PANEL_WIDTH[side];
  const direction = side === "left" ? 1 : -1;
  const resize = (w: number) => onWidthChange(clamp(Math.round(w), min, max));
  return (
    <aside aria-label={label} className="relative flex shrink-0 flex-col rounded-panel border border-line bg-panel" style={{ width }}>
      {children}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={t("resizePanel")}
        aria-valuenow={width}
        aria-valuemin={min}
        aria-valuemax={max}
        tabIndex={0}
        className={cn("group absolute inset-y-5 grid w-3 cursor-ew-resize touch-none place-items-center", side === "left" ? "-right-2.5" : "-left-2.5")}
        onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId) && e.movementX !== 0) {
            const panel = e.currentTarget.parentElement?.getBoundingClientRect();
            if (panel) resize(side === "left" ? e.clientX - panel.left : panel.right - e.clientX);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") resize(width - 16 * direction);
          if (e.key === "ArrowRight") resize(width + 16 * direction);
        }}
      >
        <span aria-hidden className="h-full w-1 rounded-full transition-colors group-hover:bg-selection/40 group-active:bg-selection/70" />
      </div>
    </aside>
  );
}

interface SidePanelProps<T extends string> {
  width: number;
  onWidthChange: (width: number) => void;
  tab: T;
  onTabChange: (tab: T) => void;
  tabs: { id: T; label: string; content: ReactNode }[];
}

/** What the document consists of, on the left. */
export function SidePanel<T extends string>({ width, onWidthChange, tab, onTabChange, tabs }: SidePanelProps<T>) {
  return (
    <Frame side="left" width={width} onWidthChange={onWidthChange}>
      <Tabs.Root value={tab} onValueChange={(v) => onTabChange(v as T)} className="flex min-h-0 flex-1 flex-col">
        <Tabs.List className="flex shrink-0 gap-0.5 px-2 pt-2 pb-1.5">
          {tabs.map((x) => (
            <Tabs.Trigger key={x.id} value={x.id} className="h-8 min-w-0 truncate rounded-control px-1.5 text-ink-soft transition-colors hover:text-ink data-[state=active]:font-medium data-[state=active]:text-ink">
              {x.label}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        {tabs.map((x) => (
          <Tabs.Content key={x.id} value={x.id} className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto outline-none" tabIndex={-1}>
            {x.content}
          </Tabs.Content>
        ))}
      </Tabs.Root>
    </Frame>
  );
}

/** Exact settings, on the right and only on request. */
export function SettingsPanel({ title, width, onWidthChange, onClose, children }: { title: string; width: number; onWidthChange: (width: number) => void; onClose: () => void; children: ReactNode }) {
  const t = useT();
  return (
    <Frame side="right" width={width} onWidthChange={onWidthChange} label={title}>
      <header className="flex h-12 shrink-0 items-center justify-between pr-2 pl-4">
        <h2 className="truncate text-sm font-semibold">{title}</h2>
        <IconButton size="small" icon={X} label={t("close")} onClick={onClose} />
      </header>
      <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">{children}</div>
    </Frame>
  );
}
