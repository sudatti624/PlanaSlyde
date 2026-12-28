import { Play, Square, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { useStore } from "zustand";
import { updateAnimation } from "@/editor/animationActions";
import { animationPreview, playAnimations, scrubAnimations, stopAnimationPreview, timelineOf } from "@/editor/animationPreview";
import { sealHistory } from "@/editor/documentStore";
import { selectAnimation } from "@/editor/editorStore";
import { updateSettings } from "@/editor/settings";
import { stepOffsets, totalDuration, type TimelineItem } from "@/engine/animation";
import { clamp } from "@/engine/geometry";
import { useDocument, useEditor, useSlide, useT } from "../hooks";
import { IconButton } from "../primitives/Button";
import { cn } from "../primitives/cn";

export const TIMELINE_HEIGHT = 216;
const LABEL = 148;
const GRID = 50;
const BAR_COLORS = { in: "bg-selection", emphasis: "bg-pink-accent", out: "bg-ink-soft" } as const;

const snap = (ms: number) => clamp(Math.round(ms / GRID) * GRID, 0, 600_000);

export function TimelinePanel() {
  const t = useT();
  const doc = useDocument();
  const slide = useSlide();
  const animationId = useEditor((s) => s.animationId);
  const playing = useStore(animationPreview, (s) => s.playing);
  const area = useRef<HTMLDivElement>(null);
  const playhead = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1);
  /** The scale stays the same while a bar is dragged, otherwise it would run away. */
  const [frozen, setFrozen] = useState<number | null>(null);
  const timeline = useMemo(() => (slide && doc ? timelineOf(slide, doc.slideSize) : null), [slide, doc]);

  useEffect(() => {
    const element = area.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setWidth(Math.max(1, element.clientWidth - LABEL - 24)));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const total = timeline ? totalDuration(timeline) : 0;
  const span = frozen ?? Math.max(2000, total * 1.15);
  const scale = width / span;

  // Follows the playback without rendering React on every frame.
  useEffect(() => {
    const show = () => {
      const { poses, time } = animationPreview.getState();
      const line = playhead.current;
      if (!line) return;
      line.style.transform = `translateX(${time * scale}px)`;
      line.style.opacity = poses ? "1" : "0";
    };
    show();
    return animationPreview.subscribe(show);
  }, [scale]);

  if (!timeline || !slide) return null;
  const offsets = stepOffsets(timeline);
  const names = new Map(slide.nodes.map((n) => [n.id, n.type === "text" ? n.text.split("\n")[0] || n.name : n.name]));
  const tick = [100, 250, 500, 1000, 2000, 5000, 10_000, 30_000, 60_000].find((x) => x * scale >= 56) ?? 120_000;
  const scrub = (e: PointerEvent<HTMLElement>) => scrubAnimations(clamp((e.clientX - e.currentTarget.getBoundingClientRect().left) / scale, 0, total));
  return (
    <section data-motion aria-label={t("motionTimeline")} className="glass flex h-full flex-col overflow-hidden rounded-panel">
      <header className="flex h-10 shrink-0 items-center gap-1 pr-2 pl-3">
        <h2 className="mr-1 font-semibold">{t("motionTimeline")}</h2>
        <IconButton size="small" side="top" icon={playing ? Square : Play} label={t(playing ? "motionStop" : "motionPlay")} disabled={timeline.items.length === 0} onClick={() => (playing ? stopAnimationPreview() : playAnimations())} />
        <IconButton size="small" side="top" className="ml-auto" icon={X} label={t("close")} onClick={() => updateSettings({ timelineOpen: false })} />
      </header>
      <div ref={area} className="relative min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
        <div className="sticky top-0 z-10 flex h-6 border-b border-line bg-popover text-[11px] text-ink-soft">
          <span style={{ width: LABEL }} className="shrink-0" />
          <div
            role="slider" tabIndex={0} aria-label={t("timelineRuler")} aria-valuemin={0} aria-valuemax={total} aria-valuenow={0}
            className="relative cursor-ew-resize touch-none" style={{ width }}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              scrub(e);
            }}
            onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && scrub(e)}
            onKeyDown={(e) => {
              const step = e.key === "ArrowLeft" ? -100 : e.key === "ArrowRight" ? 100 : 0;
              if (step) scrubAnimations(clamp(animationPreview.getState().time + step, 0, total));
            }}
          >
            {Array.from({ length: Math.floor(span / tick) + 1 }, (_, i) => (
              <span key={i} className="absolute top-1 pl-1 tabular-nums before:absolute before:top-0 before:left-0 before:h-4 before:w-px before:bg-line" style={{ left: i * tick * scale }}>{(i * tick) / 1000}</span>
            ))}
          </div>
        </div>
        {timeline.items.length === 0 && <p className="px-3 py-4 text-ink-soft">{t("timelineEmpty")}</p>}
        <ol className="relative">
          {offsets.slice(1).map((x, i) => (
            <li key={i} aria-hidden title={t("timelineStep", { n: i + 1 })} className="absolute inset-y-0 w-px bg-selection/50" style={{ left: LABEL + x * scale }} />
          ))}
          {timeline.items.map((item) => (
            <li key={item.animation.id} className={cn("flex h-8 items-center", item.animation.id === animationId && "bg-active/60")}>
              <button type="button" className="h-full shrink-0 truncate px-3 text-left" style={{ width: LABEL }} onClick={() => selectAnimation(item.animation)}>{names.get(item.animation.nodeId)}</button>
              <div className="relative h-full" style={{ width }}>
                <Bar item={item} left={((offsets[item.step] ?? 0) + item.start) * scale} scale={scale} active={item.animation.id === animationId}
                  label={`${names.get(item.animation.nodeId)}: ${t(`preset.${item.animation.preset}`)}`} onDrag={(on) => setFrozen(on ? span : null)} />
              </div>
            </li>
          ))}
        </ol>
        <div className="pointer-events-none absolute inset-y-0 z-20 overflow-hidden" style={{ left: LABEL, width: width + 2 }}>
          <div ref={playhead} className="h-full w-0.5 rounded-full bg-pink-accent opacity-0" />
        </div>
      </div>
    </section>
  );
}

interface BarProps { item: TimelineItem; left: number; scale: number; active: boolean; label: string; onDrag: (dragging: boolean) => void }

/** Dragging changes the delay, the right end the duration. The arrow keys do the same. */
function Bar({ item, left, scale, active, label, onDrag }: BarProps) {
  const { animation: a } = item;
  const drag = useRef<{ x: number; delay: number; duration: number; resize: boolean } | null>(null);
  const change = (patch: { delay?: number; duration?: number }) => updateAnimation(a.id, patch, "timeline");
  const onPointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    const { right, width } = e.currentTarget.getBoundingClientRect();
    e.currentTarget.setPointerCapture(e.pointerId);
    selectAnimation(a);
    drag.current = { x: e.clientX, delay: a.delay, duration: a.duration, resize: a.preset !== "appear" && width > 14 && right - e.clientX < 8 };
    onDrag(true);
  };
  const onPointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d) return;
    const delta = (e.clientX - d.x) / scale;
    const runs = Math.max(1, item.endless ? 1 : a.repeat);
    if (d.resize) {
      const duration = Math.max(GRID, snap(d.duration + delta / runs));
      if (duration !== a.duration) change({ duration });
    } else {
      const delay = snap(d.delay + delta);
      if (delay !== a.delay) change({ delay });
    }
  };
  const onRelease = () => {
    if (!drag.current) return;
    drag.current = null;
    onDrag(false);
    sealHistory();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const step = e.key === "ArrowLeft" ? -GRID : e.key === "ArrowRight" ? GRID : 0;
    if (!step) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.shiftKey && a.preset !== "appear") change({ duration: Math.max(GRID, snap(a.duration + step)) });
    else change({ delay: snap(a.delay + step) });
  };
  const width = Math.max(8, (item.end - item.start) * scale);
  return (
    <button
      type="button" aria-label={label} title={label} aria-pressed={active}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onRelease} onPointerCancel={onRelease} onKeyDown={onKeyDown}
      className={cn("absolute top-1.5 h-5 cursor-grab touch-none rounded-md opacity-80 transition-opacity hover:opacity-100 active:cursor-grabbing", BAR_COLORS[a.kind], active && "opacity-100 ring-2 ring-selection ring-offset-1 ring-offset-popover", item.endless && "rounded-r-none [mask-image:linear-gradient(to_right,#000_40%,transparent)]")}
      style={{ left, width }}
    >
      {item.tracks.flatMap((track) => (a.preset === "keyframes" ? track.keys.map((k, i) => <span key={`${track.property}${i}`} aria-hidden className="pointer-events-none absolute top-1.5 size-2 -translate-x-1/2 rotate-45 rounded-[1px] bg-white" style={{ left: `${k.at * 100}%` }} />) : []))}
      <span aria-hidden className="absolute inset-y-0 right-0 w-2 cursor-ew-resize" />
    </button>
  );
}
