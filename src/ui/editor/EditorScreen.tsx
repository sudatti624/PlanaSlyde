import { useState } from "react";
import type { CanvasController } from "@/editor/CanvasController";
import { updateSettings } from "@/editor/settings";
import { useEditor, useSettings, useT } from "../hooks";
import { FlowPanel } from "../panels/FlowPanel";
import { FormatPanel } from "../panels/FormatPanel";
import { LayersPanel } from "../panels/LayersPanel";
import { MotionPanel } from "../panels/MotionPanel";
import { SlidesPanel } from "../panels/SlidesPanel";
import { CanvasView } from "./CanvasView";
import { NotesPanel } from "./NotesPanel";
import { SettingsPanel, SidePanel } from "./SidePanel";
import { StatusBar } from "./StatusBar";
import { TimelinePanel, TIMELINE_HEIGHT } from "./TimelinePanel";
import { ToolBar } from "./ToolBar";
import { TopBar } from "./TopBar";

/** Everything has a place of its own. Nothing covers the slide. */
export function EditorScreen({ dark, onOpenSettings }: { dark: boolean; onOpenSettings: () => void }) {
  const t = useT();
  const [controller, setController] = useState<CanvasController | null>(null);
  const flow = useEditor((s) => s.view === "flow");
  const { leftOpen, rightOpen, flowOpen, leftWidth, rightWidth, leftTab, rightTab, timelineOpen, notesOpen } = useSettings((s) => s);
  const resizeRight = (rightWidth: number) => updateSettings({ rightWidth });
  return (
    <div className="flex h-full flex-col px-2.5 pb-2.5">
      <TopBar onOpenSettings={onOpenSettings} />
      <ToolBar />
      <div className="flex min-h-0 flex-1 gap-2 pt-2">
        {leftOpen && (
          <SidePanel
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
        <main className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-panel border border-line bg-canvas">
          <div className="relative min-h-0 flex-1"><CanvasView dark={dark} controller={controller} onReady={setController} /></div>
          {timelineOpen && !flow && <div className="shrink-0 border-t border-line" style={{ height: TIMELINE_HEIGHT }}><TimelinePanel /></div>}
          {notesOpen && !timelineOpen && !flow && <NotesPanel />}
          <StatusBar controller={controller} />
        </main>
        {flow && flowOpen && <SettingsPanel title={t("connections")} width={rightWidth} onWidthChange={resizeRight} onClose={() => updateSettings({ flowOpen: false })}><FlowPanel /></SettingsPanel>}
        {!flow && rightOpen && (
          <SettingsPanel title={t(rightTab)} width={rightWidth} onWidthChange={resizeRight} onClose={() => updateSettings({ rightOpen: false })}>
            {rightTab === "motion" ? <MotionPanel /> : <FormatPanel />}
          </SettingsPanel>
        )}
      </div>
    </div>
  );
}
