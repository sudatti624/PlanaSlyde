import { useState } from "react";
import type { CanvasController } from "@/editor/CanvasController";
import { updateSettings } from "@/editor/settings";
import { useEditor, useSettings, useT } from "../hooks";
import { DesignPanel } from "../panels/DesignPanel";
import { FlowPanel } from "../panels/FlowPanel";
import { LayersPanel } from "../panels/LayersPanel";
import { LayoutPanel } from "../panels/LayoutPanel";
import { MotionPanel } from "../panels/MotionPanel";
import { SlidesPanel } from "../panels/SlidesPanel";
import { CanvasView } from "./CanvasView";
import { NotesPanel, NOTES_HEIGHT } from "./NotesPanel";
import { SidePanel } from "./SidePanel";
import { TimelinePanel, TIMELINE_HEIGHT } from "./TimelinePanel";
import { ToolBar } from "./ToolBar";
import { TopBar } from "./TopBar";
import { ZoomControl } from "./ZoomControl";

export function EditorScreen({ dark, onOpenSettings }: { dark: boolean; onOpenSettings: () => void }) {
  const t = useT();
  const [controller, setController] = useState<CanvasController | null>(null);
  const flow = useEditor((s) => s.view === "flow");
  const { leftOpen, rightOpen, leftWidth, rightWidth, leftTab, rightTab, timelineOpen, notesOpen } = useSettings((s) => s);
  const left = leftOpen ? leftWidth + 24 : 12;
  const right = rightOpen ? rightWidth + 24 : 12;
  const timeline = timelineOpen && !flow;
  const notes = notesOpen && !timeline && !flow;
  const bottom = timeline ? TIMELINE_HEIGHT + 12 : notes ? NOTES_HEIGHT + 12 : 0;
  return (
    <div className="flex h-full flex-col px-2.5 pb-2.5">
      <TopBar onOpenSettings={onOpenSettings} />
      <main className="relative min-h-0 flex-1 overflow-hidden rounded-stage border border-line bg-canvas">
        <CanvasView dark={dark} controller={controller} onReady={setController} insetLeft={left} insetRight={right} insetBottom={bottom} />
        {leftOpen && (
          <SidePanel
            side="left"
            width={leftWidth}
            onWidthChange={(leftWidth) => updateSettings({ leftWidth })}
            tab={flow ? "slides" : leftTab}
            onTabChange={(leftTab) => updateSettings({ leftTab })}
            tabs={[
              { id: "slides", label: t("slides"), content: <SlidesPanel ready={controller !== null} /> },
              ...(flow ? [] : [{ id: "layers" as const, label: t("layers"), content: <LayersPanel /> }]),
            ]}
          />
        )}
        {rightOpen && flow && (
          <SidePanel side="right" width={rightWidth} onWidthChange={(rightWidth) => updateSettings({ rightWidth })} tab="flow" onTabChange={() => undefined} tabs={[{ id: "flow", label: t("flow"), content: <FlowPanel /> }]} />
        )}
        {rightOpen && !flow && (
          <SidePanel
            side="right"
            width={rightWidth}
            onWidthChange={(rightWidth) => updateSettings({ rightWidth })}
            tab={rightTab}
            onTabChange={(rightTab) => updateSettings({ rightTab })}
            tabs={[
              { id: "design", label: t("design"), content: <DesignPanel /> },
              { id: "layout", label: t("layout"), content: <LayoutPanel /> },
              { id: "motion", label: t("motion"), content: <MotionPanel /> },
            ]}
          />
        )}
        <div className="pointer-events-none absolute flex items-end justify-center" style={{ left, right, bottom: bottom + 12 }}>
          <ToolBar />
        </div>
        <div className="absolute" style={{ right, bottom: bottom + 12 }}>
          <ZoomControl controller={controller} />
        </div>
        {notes && <div className="absolute bottom-3" style={{ left, right, height: NOTES_HEIGHT }}><NotesPanel /></div>}
        {timeline && <div className="absolute bottom-3" style={{ left, right, height: TIMELINE_HEIGHT }}><TimelinePanel /></div>}
      </main>
    </div>
  );
}
