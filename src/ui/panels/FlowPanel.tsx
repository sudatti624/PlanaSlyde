import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ChevronRight, CircleAlert, Flag, LayoutGrid, Play, Route, Trash2 } from "lucide-react";
import { useMemo } from "react";
import { present, previewEdge, selectEdge, selectSlides, setView } from "@/editor/editorStore";
import {
  applyTransitionToAll, arrangeFlow, deleteFlowSelection, makeDefaultEdge, setAllowLoop, setFlowBackground, setStartSlide, updateTransition,
} from "@/editor/flowActions";
import { flowIssues } from "@/engine/flow";
import { TRANSITION_TYPES, type FlowEdge, type PlanaDocument, type Transition } from "@/engine/model";
import type { MessageKey } from "@/i18n/messages";
import { useDocument, useEditor, useT } from "../hooks";
import { Button } from "../primitives/Button";
import { ColorRow, Row, Segmented, SliderRow } from "../primitives/Fields";
import { EasingEditor } from "./EasingEditor";
import { Section } from "./Section";

const TYPE_LABELS: Record<Transition["type"], MessageKey> = {
  camera: "trCamera", morph: "trMorph", fade: "trFade", push: "trPush", wipe: "trWipe", zoom: "trZoom", none: "trNone",
};
const DIRECTIONS = [["left", ArrowLeft, "dirLeft"], ["right", ArrowRight, "dirRight"], ["up", ArrowUp, "dirUp"], ["down", ArrowDown, "dirDown"]] as const;
const listItem = "flex h-9 w-full items-center gap-2 rounded-control px-2.5 text-left transition-colors hover:bg-hover [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-ink-soft";

export function FlowPanel() {
  const doc = useDocument();
  const edgeId = useEditor((s) => s.edgeId);
  const selected = useEditor((s) => s.flowSelection);
  if (!doc) return null;
  const edge = doc.flow.edges.find((e) => e.id === edgeId);
  if (edge) return <EdgeSettings key={edge.id} edge={edge} doc={doc} />;
  const [slideId] = selected;
  return selected.length === 1 && slideId ? <SlideSettings slideId={slideId} doc={doc} /> : <Overview doc={doc} />;
}

function EdgeSettings({ edge, doc }: { edge: FlowEdge; doc: PlanaDocument }) {
  const t = useT();
  const { transition } = edge;
  const change = (patch: Partial<Transition>, mergeKey: string | null = null) => updateTransition(edge.id, patch, mergeKey);
  const directional = transition.type === "push" || transition.type === "wipe";
  return (
    <>
      <Section title={t("connection")}>
        <p className="flex min-w-0 items-center gap-1.5 text-ink-soft">
          <span className="truncate">{doc.slides[edge.from]?.name}</span><ArrowRight aria-hidden className="size-3.5 shrink-0" /><span className="truncate">{doc.slides[edge.to]?.name}</span>
        </p>
        {edge.isDefault
          ? <p className="flex items-center gap-1.5 text-xs text-ink-soft"><Route aria-hidden className="size-3.5 text-selection" />{t("isDefault")}</p>
          : <Button variant="soft" onClick={() => makeDefaultEdge(edge.id)}><Route aria-hidden />{t("makeDefault")}</Button>}
      </Section>
      <Section title={t("transition")}>
        <div role="group" aria-label={t("transition")} className="grid grid-cols-2 gap-1.5">
          {[...TRANSITION_TYPES].reverse().map((type) => (
            <button key={type} type="button" aria-pressed={type === transition.type} onClick={() => change({ type })}
              className="h-9 rounded-[10px] bg-field px-2 transition-colors hover:bg-hover aria-pressed:font-medium aria-pressed:ring-2 aria-pressed:ring-selection">
              {t(TYPE_LABELS[type])}
            </button>
          ))}
        </div>
        {transition.type !== "none" && (
          <SliderRow label={t("duration")} suffix={t("seconds")} min={0.1} max={5} step={0.1} value={transition.duration / 1000}
            onChange={(v) => change({ duration: Math.round(Math.min(20, v) * 1000) }, "duration")} />
        )}
        {directional && (
          <Row label={t("direction")}>
            <Segmented label={t("direction")} value={transition.direction} onChange={(direction) => change({ direction })}
              options={DIRECTIONS.map(([value, Icon, label]) => ({ value, label: <Icon aria-hidden />, title: t(label) }))} />
          </Row>
        )}
        {transition.type === "morph" && <p className="text-xs leading-relaxed text-ink-soft">{t("trMorphHint")}</p>}
        {transition.type === "camera" && (
          <>
            <SliderRow label={t("cameraLift")} min={0} max={3} step={0.1} value={transition.lift} onChange={(v) => change({ lift: Math.min(3, v) }, "lift")} />
            <SliderRow label={t("cameraTilt")} suffix="°" min={-45} max={45} value={transition.tilt} onChange={(v) => change({ tilt: Math.max(-180, Math.min(180, v)) }, "tilt")} />
          </>
        )}
      </Section>
      {transition.type !== "none" && (
        <Section title={t("easing")}>
          <EasingEditor value={transition.easing} onChange={(easing, key) => change({ easing }, key)} />
        </Section>
      )}
      <Section title={t("actions")} hideTitle>
        <Button variant="soft" onClick={() => previewEdge(edge)}><Play aria-hidden />{t("preview")}</Button>
        {doc.flow.edges.length > 1 && <Button variant="soft" onClick={() => applyTransitionToAll(transition)}>{t("applyToAll")}</Button>}
        <Button variant="danger" onClick={deleteFlowSelection}><Trash2 aria-hidden />{t("deleteConnection")}</Button>
      </Section>
    </>
  );
}

function SlideSettings({ slideId, doc }: { slideId: string; doc: PlanaDocument }) {
  const t = useT();
  const outgoing = doc.flow.edges.filter((e) => e.from === slideId);
  const isStart = doc.flow.startSlideId === slideId;
  return (
    <>
      <Section title={doc.slides[slideId]?.name ?? ""}>
        <Button variant="soft" onClick={() => setView("slide")}>{t("editSlide")}</Button>
        <Button variant="soft" onClick={() => present(slideId)}><Play aria-hidden />{t("presentFromHere")}</Button>
        {isStart
          ? <p className="flex items-center gap-1.5 text-xs text-ink-soft"><Flag aria-hidden className="size-3.5 text-selection" />{t("isStart")}</p>
          : <Button variant="soft" onClick={() => setStartSlide(slideId)}><Flag aria-hidden />{t("makeStart")}</Button>}
      </Section>
      <Section title={t("connectionsOut")}>
        {outgoing.length === 0 && <p className="leading-relaxed text-ink-soft">{t("connectHint")}</p>}
        <ul className="-mx-1.5">
          {outgoing.map((e) => (
            <li key={e.id}>
              <button type="button" className={listItem} onClick={() => selectEdge(e.id)}>
                <ArrowRight aria-hidden /><span className="truncate">{doc.slides[e.to]?.name}</span>
                {e.isDefault && <span className="ml-auto text-xs text-ink-soft">{t("default")}</span>}
                <ChevronRight aria-hidden className={e.isDefault ? "" : "ml-auto"} />
              </button>
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}

function Overview({ doc }: { doc: PlanaDocument }) {
  const t = useT();
  const issues = useMemo(() => flowIssues(doc.flow, doc.slideOrder), [doc.flow, doc.slideOrder]);
  return (
    <>
      <Section title={t("flow")} hideTitle>
        <p className="leading-relaxed text-ink-soft">{t("connectHint")}</p>
        <Button variant="soft" onClick={arrangeFlow}><LayoutGrid aria-hidden />{t("autoArrange")}</Button>
        <ColorRow label={t("background")} value={doc.flow.background} onChange={setFlowBackground} />
      </Section>
      {issues.length > 0 && (
        <Section title={t("flowIssues")}>
          <ul className="-mx-1.5 grid gap-1">
            {issues.map((issue) => (
              <li key={issue.kind + issue.slideId}>
                <button type="button" className={`${listItem} h-auto py-2`} onClick={() => (issue.kind === "loop" ? selectEdge(issue.edgeId) : selectSlides([issue.slideId]))}>
                  <CircleAlert aria-hidden className="!text-pink-accent" />
                  <span>{t(issue.kind === "loop" ? "issueLoop" : "issueUnreachable", { name: doc.slides[issue.slideId]?.name ?? "" })}</span>
                </button>
                {issue.kind === "loop" && <Button variant="soft" className="mt-1 ml-1.5" onClick={() => setAllowLoop(issue.edgeId, true)}>{t("allowLoop")}</Button>}
              </li>
            ))}
          </ul>
        </Section>
      )}
    </>
  );
}
