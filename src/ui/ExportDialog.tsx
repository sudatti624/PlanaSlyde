import { composeDocument } from "@/engine/masters";
import { useEffect, useMemo, useRef, useState } from "react";
import { EXPORT_PIXELS, exportSlides, type Exported, type ExportOptions } from "@/editor/export";
import { editorStore } from "@/editor/editorStore";
import { EncoderMissingError, planVideo } from "@/editor/video";
import { useDocument, useEditor, useT } from "./hooks";
import { Button } from "./primitives/Button";
import { Row, Segmented } from "./primitives/Fields";
import { Modal } from "./primitives/Modal";
import { VideoFields } from "./VideoFields";

type Phase = { type: "choose" } | { type: "running"; done: number; total: number } | { type: "done"; result: Exported } | { type: "failed"; encoder: boolean };

const report = (state: "idle" | "running" | "done" | "failed", done = 0, total = 0) => editorStore.setState({ exportJob: { state, done, total } });

export function ExportDialog() {
  const open = useEditor((s) => s.exportOpen);
  return open ? <Content /> : null;
}

function Content() {
  const t = useT();
  const doc = useDocument();
  const [request] = useState(() => editorStore.getState().exportRequest);
  const [options, setOptions] = useState<ExportOptions>({ format: request?.format ?? "pdf", slides: request?.slides ?? "all", detail: request?.detail ?? "standard", video: { format: request?.videoFormat ?? "mp4", size: request?.videoFormat === "gif" ? 960 : 1920, fps: 30, quality: "standard", pause: 2, transparent: false } });
  const [phase, setPhase] = useState<Phase>({ type: "choose" });
  const seconds = useMemo(() => (doc && options.format === "video" ? planVideo(composeDocument(doc), options.slides === "all" ? null : editorStore.getState().slideId, options.video.pause).duration / 1000 : 0), [doc, options]);
  const abort = useRef<AbortController>(null);
  const change = (patch: Partial<ExportOptions>) => setOptions((o) => ({ ...o, ...patch }));
  const close = () => {
    abort.current?.abort();
    const { exportJob } = editorStore.getState();
    editorStore.setState({ exportOpen: false, exportRequest: null, ...(exportJob.state === "running" && { exportJob: { state: "idle", done: 0, total: 0 } }) });
  };
  const start = async () => {
    const controller = new AbortController();
    abort.current = controller;
    try {
      const result = await exportSlides(options, (done, total) => {
        setPhase({ type: "running", done, total });
        report("running", done, total);
      }, controller.signal);
      setPhase(result === null ? { type: "choose" } : { type: "done", result });
      report(result === null ? "idle" : "done");
    } catch (e) {
      console.warn(e);
      report("failed");
      setPhase({ type: "failed", encoder: e instanceof EncoderMissingError });
    }
  };
  const begin = useRef(start);
  useEffect(() => {
    if (!request) return;
    // On the next turn, so that nothing opens twice for an effect that is undone at once.
    const timer = setTimeout(() => void begin.current());
    return () => clearTimeout(timer);
  }, [request]);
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
          <p role="status" className="tabular-nums">{t(options.format === "video" ? "exportRunningPart" : "exportRunning", { n: phase.done, total: phase.total })}</p>
          <progress aria-label={t("exportTitle")} value={phase.done} max={phase.total} className="h-1.5 w-full overflow-hidden rounded-full bg-field [&::-webkit-progress-bar]:bg-field [&::-webkit-progress-value]:bg-selection" />
          <Button variant="soft" className="justify-self-end" onClick={() => abort.current?.abort()}>{t("cancel")}</Button>
        </div>
      ) : (
        <div className="grid gap-3">
          <Row label={t("exportFormat")}>
            <Segmented label={t("exportFormat")} value={options.format} onChange={(format) => change({ format })} options={[{ value: "pdf", label: "PDF" }, { value: "png", label: "PNG" }, { value: "pptx", label: "PowerPoint" }, { value: "video", label: t("exportVideo") }]} />
          </Row>
          <Row label={t("exportRange")}>
            <Segmented label={t("exportRange")} value={options.slides} onChange={(slides) => change({ slides })}
              options={[{ value: "all", label: options.format === "video" ? t("exportWay") : t("exportAll", { n: doc?.slideOrder.length ?? 0 }) }, { value: "current", label: t("exportCurrent") }]} />
          </Row>
          {options.format === "video" && doc && <VideoFields doc={doc} options={options.video} seconds={seconds} onChange={(video) => change({ video: { ...options.video, ...video } })} />}
          {(options.format === "pdf" || options.format === "png") && <Row label={t("exportDetail")}>
            <Segmented label={t("exportDetail")} value={options.detail} onChange={(detail) => change({ detail })}
              options={[{ value: "standard", label: `${t("exportStandard")} (${EXPORT_PIXELS.standard} px)` }, { value: "high", label: `${t("exportHigh")} (${EXPORT_PIXELS.high} px)` }]} />
          </Row>}
          <p className="mt-1 leading-relaxed text-ink-soft">{t(options.format === "pdf" ? "exportPdfHint" : options.format === "pptx" ? "exportPptxHint" : options.format === "video" ? (options.video.format === "gif" ? "exportGifHint" : "exportVideoHint") : options.slides === "all" ? "exportPngsHint" : "exportPngHint")}</p>
          {phase.type === "failed" && <p role="alert" className="text-danger">{t(phase.encoder ? "errEncoder" : "errExport")}</p>}
          <div className="mt-2 flex justify-end gap-2">
            <Button onClick={close}>{t("cancel")}</Button>
            <Button variant="primary" onClick={() => void start()}>{t("exportStart")}</Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
