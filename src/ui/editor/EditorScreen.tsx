import { useState } from "react";
import type { CanvasController } from "@/editor/CanvasController";
import { updateSettings } from "@/editor/settings";
import { useDocument, useEditor, useSelectedNodes, useSettings, useT } from "../hooks";
import { FlowPanel } from "../panels/FlowPanel";
import { FormatPanel } from "../panels/FormatPanel";
import { LayersPanel } from "../panels/LayersPanel";
import { ComponentsPanel } from "../panels/ComponentsPanel";
import { MasterBar } from "../panels/Masters";
import { MotionPanel } from "../panels/MotionPanel";
import { SlidesPanel } from "../panels/SlidesPanel";
import { CanvasView } from "./CanvasView";
import { CropDialog } from "./CropDialog";
import { IconDialog } from "./IconDialog";
import { CHART_DATA_HEIGHT, ChartDataPanel } from "./ChartDataPanel";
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
  const doc = useDocument();
  const slideId = useEditor((s) => s.slideId);
  const [selected, ...others] = useSelectedNodes();
  const chartOpen = useEditor((s) => s.chartDataOpen);
  const chart = chartOpen && !flow && selected?.type === "chart" && others.length === 0 && !selected.locked ? selected : null;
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
              ...(flow ? [] : [{ id: "layers" as const, label: t("layers"), content: <LayersPanel /> }, { id: "components" as const, label: t("components"), content: <ComponentsPanel /> }]),
            ]}
          />
        )}
        <main className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-panel border border-line bg-canvas">
          {!flow && doc && slideId && doc.masters.includes(slideId) && <MasterBar doc={doc} masterId={slideId} />}
          <div className="relative min-h-0 flex-1"><CanvasView dark={dark} controller={controller} onReady={setController} /></div>
          {chart && <div className="shrink-0 border-t border-line" style={{ height: CHART_DATA_HEIGHT }}><ChartDataPanel chart={chart} /></div>}
          {timelineOpen && !flow && !chart && <div className="shrink-0 border-t border-line" style={{ height: TIMELINE_HEIGHT }}><TimelinePanel /></div>}
          {notesOpen && !timelineOpen && !flow && !chart && <NotesPanel />}
          <StatusBar controller={controller} />
        </main>
        {flow && flowOpen && <SettingsPanel title={t("connections")} width={rightWidth} onWidthChange={resizeRight} onClose={() => updateSettings({ flowOpen: false })}><FlowPanel /></SettingsPanel>}
        {!flow && rightOpen && (
          <SettingsPanel title={t(rightTab)} width={rightWidth} onWidthChange={resizeRight} onClose={() => updateSettings({ rightOpen: false })}>
            {rightTab === "motion" ? <MotionPanel /> : <FormatPanel />}
          </SettingsPanel>
        )}
      </div>
      <CropDialog />
      <IconDialog />
    </div>
  );
}
