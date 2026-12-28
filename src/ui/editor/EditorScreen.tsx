import { useState } from "react";
import type { CanvasController } from "@/editor/CanvasController";
import { updateSettings } from "@/editor/settings";
import { useSettings, useT } from "../hooks";
import { DesignPanel } from "../panels/DesignPanel";
import { LayersPanel } from "../panels/LayersPanel";
import { LayoutPanel } from "../panels/LayoutPanel";
import { SlidesPanel } from "../panels/SlidesPanel";
import { CanvasView } from "./CanvasView";
import { SidePanel } from "./SidePanel";
import { ToolBar } from "./ToolBar";
import { TopBar } from "./TopBar";
import { ZoomControl } from "./ZoomControl";

export function EditorScreen({ dark, onOpenSettings }: { dark: boolean; onOpenSettings: () => void }) {
  const t = useT();
  const [controller, setController] = useState<CanvasController | null>(null);
  const { leftOpen, rightOpen, leftWidth, rightWidth, leftTab, rightTab } = useSettings((s) => s);
  const left = leftOpen ? leftWidth + 24 : 12;
  const right = rightOpen ? rightWidth + 24 : 12;
  return (
    <div className="flex h-full flex-col px-2.5 pb-2.5">
      <TopBar onOpenSettings={onOpenSettings} />
      <main className="relative min-h-0 flex-1 overflow-hidden rounded-stage border border-line bg-canvas">
        <CanvasView dark={dark} controller={controller} onReady={setController} insetLeft={left} insetRight={right} />
        {leftOpen && (
          <SidePanel
            side="left"
            width={leftWidth}
            onWidthChange={(leftWidth) => updateSettings({ leftWidth })}
            tab={leftTab}
            onTabChange={(leftTab) => updateSettings({ leftTab })}
            tabs={[
              { id: "slides", label: t("slides"), content: <SlidesPanel ready={controller !== null} /> },
              { id: "layers", label: t("layers"), content: <LayersPanel /> },
            ]}
          />
        )}
        {rightOpen && (
          <SidePanel
            side="right"
            width={rightWidth}
            onWidthChange={(rightWidth) => updateSettings({ rightWidth })}
            tab={rightTab}
            onTabChange={(rightTab) => updateSettings({ rightTab })}
            tabs={[
              { id: "design", label: t("design"), content: <DesignPanel /> },
              { id: "layout", label: t("layout"), content: <LayoutPanel /> },
            ]}
          />
        )}
        <div className="pointer-events-none absolute bottom-3 flex items-end justify-center" style={{ left, right }}>
          <ToolBar />
        </div>
        <div className="absolute bottom-3" style={{ right }}>
          <ZoomControl controller={controller} />
        </div>
      </main>
    </div>
  );
}
