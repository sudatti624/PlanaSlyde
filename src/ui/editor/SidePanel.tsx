import { Tabs } from "radix-ui";
import type { ReactNode } from "react";
import { PANEL_WIDTH } from "@/editor/settings";
import { clamp } from "@/engine/geometry";
import { useT } from "../hooks";
import { cn } from "../primitives/cn";

interface SidePanelProps<T extends string> {
  side: "left" | "right";
  width: number;
  onWidthChange: (width: number) => void;
  tab: T;
  onTabChange: (tab: T) => void;
  tabs: { id: T; label: string; content: ReactNode }[];
}

/** Floating panel with tabs. The inner edge can be dragged or moved with the arrow keys. */
export function SidePanel<T extends string>({ side, width, onWidthChange, tab, onTabChange, tabs }: SidePanelProps<T>) {
  const t = useT();
  const direction = side === "left" ? 1 : -1;
  const resize = (w: number) => onWidthChange(clamp(Math.round(w), PANEL_WIDTH.min, PANEL_WIDTH.max));
  return (
    <aside className={cn("glass absolute top-3 bottom-3 rounded-panel", side === "left" ? "left-3" : "right-3")} style={{ width }}>
      <Tabs.Root value={tab} onValueChange={(v) => onTabChange(v as T)} className="flex h-full flex-col">
        <Tabs.List className="flex shrink-0 gap-1 px-3 pt-3 pb-2">
          {tabs.map((x) => (
            <Tabs.Trigger
              key={x.id}
              value={x.id}
              className="h-8 rounded-control px-3 font-medium text-ink-soft transition-colors hover:text-ink data-[state=active]:bg-active data-[state=active]:text-ink"
            >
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
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={t("resizePanel")}
        aria-valuenow={width}
        aria-valuemin={PANEL_WIDTH.min}
        aria-valuemax={PANEL_WIDTH.max}
        tabIndex={0}
        className={cn("group absolute inset-y-5 grid w-3.5 cursor-ew-resize touch-none place-items-center", side === "left" ? "-right-3" : "-left-3")}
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
