import { useRef, useState } from "react";
import { EXPORT_PIXELS, exportSlides, type Exported, type ExportOptions } from "@/editor/export";
import { editorStore } from "@/editor/editorStore";
import { useDocument, useEditor, useT } from "./hooks";
import { Button } from "./primitives/Button";
import { Row, Segmented } from "./primitives/Fields";
import { Modal } from "./primitives/Modal";

type Phase = { type: "choose" } | { type: "running"; done: number; total: number } | { type: "done"; result: Exported } | { type: "failed" };

export function ExportDialog() {
  const open = useEditor((s) => s.exportOpen);
  return open ? <Content /> : null;
}

function Content() {
  const t = useT();
  const doc = useDocument();
  const [options, setOptions] = useState<ExportOptions>({ format: "pdf", slides: "all", detail: "standard" });
  const [phase, setPhase] = useState<Phase>({ type: "choose" });
  const abort = useRef<AbortController>(null);
  const change = (patch: Partial<ExportOptions>) => setOptions((o) => ({ ...o, ...patch }));
  const close = () => {
    abort.current?.abort();
    editorStore.setState({ exportOpen: false });
  };
  const start = async () => {
    const controller = new AbortController();
    abort.current = controller;
    try {
      const result = await exportSlides(options, (done, total) => setPhase({ type: "running", done, total }), controller.signal);
      setPhase(result === null ? { type: "choose" } : { type: "done", result });
    } catch (e) {
      console.warn(e);
      setPhase({ type: "failed" });
    }
  };
  return (
    <Modal open onOpenChange={(next) => !next && close()} title={t("exportTitle")}>
      {phase.type === "done" ? (
        <div className="grid gap-5">
          <div role="status">
            <p>{t("exportDone")}</p>
            <p className="mt-1.5 break-all text-ink-soft select-text">{phase.result.path}</p>
            {phase.result.losses.size > 0 && (
              <ul className="mt-3 grid list-disc gap-1 pl-5 leading-relaxed text-ink-soft">
                {[...phase.result.losses].map(([what, count]) => <li key={what}>{t(`exportLoss.${what}`, { n: count })}</li>)}
              </ul>
            )}
          </div>
          <Button variant="primary" className="justify-self-end" onClick={close}>{t("close")}</Button>
        </div>
      ) : phase.type === "running" ? (
        <div className="grid gap-4">
          <p role="status" className="tabular-nums">{t("exportRunning", { n: phase.done, total: phase.total })}</p>
          <progress aria-label={t("exportTitle")} value={phase.done} max={phase.total} className="h-1.5 w-full overflow-hidden rounded-full bg-field [&::-webkit-progress-bar]:bg-field [&::-webkit-progress-value]:bg-selection" />
          <Button variant="soft" className="justify-self-end" onClick={() => abort.current?.abort()}>{t("cancel")}</Button>
        </div>
      ) : (
        <div className="grid gap-3">
          <Row label={t("exportFormat")}>
            <Segmented label={t("exportFormat")} value={options.format} onChange={(format) => change({ format })} options={[{ value: "pdf", label: "PDF" }, { value: "png", label: "PNG" }, { value: "pptx", label: "PowerPoint" }]} />
          </Row>
          <Row label={t("exportRange")}>
            <Segmented label={t("exportRange")} value={options.slides} onChange={(slides) => change({ slides })}
              options={[{ value: "all", label: t("exportAll", { n: doc?.slideOrder.length ?? 0 }) }, { value: "current", label: t("exportCurrent") }]} />
          </Row>
          {options.format !== "pptx" && <Row label={t("exportDetail")}>
            <Segmented label={t("exportDetail")} value={options.detail} onChange={(detail) => change({ detail })}
              options={[{ value: "standard", label: `${t("exportStandard")} (${EXPORT_PIXELS.standard} px)` }, { value: "high", label: `${t("exportHigh")} (${EXPORT_PIXELS.high} px)` }]} />
          </Row>}
          <p className="mt-1 leading-relaxed text-ink-soft">{t(options.format === "pdf" ? "exportPdfHint" : options.format === "pptx" ? "exportPptxHint" : options.slides === "all" ? "exportPngsHint" : "exportPngHint")}</p>
          {phase.type === "failed" && <p role="alert" className="text-danger">{t("errExport")}</p>}
          <div className="mt-2 flex justify-end gap-2">
            <Button onClick={close}>{t("cancel")}</Button>
            <Button variant="primary" onClick={() => void start()}>{t("exportStart")}</Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
