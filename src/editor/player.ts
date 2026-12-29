/** Plays a presentation. Runs outside of React and draws only while something moves. */
import { buildTimeline, evaluate, isMoving, type Poses, type Timeline } from "@/engine/animation";
import { defaultEdge } from "@/engine/flow";
import { slideRect } from "@/engine/flowGeometry";
import type { FlowEdge, PlanaDocument, Transition } from "@/engine/model";
import { textsOf } from "@/engine/table";
import { evaluateTransition } from "@/engine/transition";
import { usedAssetIds } from "@/engine/commands";
import { toLocal } from "@/engine/geometry";
import { isImageAsset, isMediaNode } from "@/engine/media";
import { MediaStage, type MediaState } from "@/renderer/MediaStage";
import type { PlayerRenderer } from "@/renderer/PlayerRenderer";
import { loadFonts } from "@/renderer/text";
import { assetBytes, mediaUrl } from "./assets";

/** Milliseconds without a frame. */
const STALLED = 1000;

export interface PlayerState {
  slideId: string;
  /** Connections to choose from, the default first. */
  choices: readonly FlowEdge[];
  moving: boolean;
  /** Whether animations are still running, apart from endless ones. */
  animating: boolean;
  /** Animation steps that have begun, not counting the automatic one. */
  step: number;
  steps: number;
  ended: boolean;
  canGoBack: boolean;
  /** Video and audio that can be heard or seen now. */
  media: MediaState;
}

export class Player {
  private current: string;
  private readonly media: MediaStage | null = null;
  private poses: Poses = new Map();
  private readonly visited: string[] = [];
  private running: { edge: FlowEdge; transition: Transition; start: number | null } | null = null;
  private ended = false;
  private frame = 0;
  private lastFrame = 0;
  private guard: ReturnType<typeof setTimeout> | undefined;
  /** When the animation steps of the current slide began. */
  private starts: number[] = [];
  private settled = true;
  private readonly timelines = new Map<string, Timeline>();

  constructor(
    private readonly renderer: PlayerRenderer,
    private readonly doc: PlanaDocument,
    start: string,
    private readonly onChange: (state: PlayerState) => void,
    private readonly reducedMotion: boolean,
    /** Without, videos stay still. */
    withMedia = true,
  ) {
    this.current = start;
    if (!withMedia) return;
    this.media = new MediaStage(doc, { urlOf: mediaUrl, bytesOf: assetBytes });
    this.media.onFrame = () => renderer.invalidate();
    this.media.onChange = () => this.onChange(this.state);
    renderer.media = this.media;
  }

  /** Loads pictures and fonts before the first frame. `finished` shows the first slide after its animations. */
  async prepare(finished = false): Promise<void> {
    const images = [...usedAssetIds(this.doc)].map((id) => {
      const info = this.doc.assets[id];
      const bytes = assetBytes(id);
      return info && isImageAsset(info) && bytes ? this.renderer.loadTexture(id, bytes, info.mime) : undefined;
    });
    const texts = Object.values(this.doc.slides).flatMap((s) => textsOf(s.nodes));
    await Promise.all([loadFonts(texts), ...images]);
    this.enter(finished);
  }

  dispose(): void {
    clearTimeout(this.guard);
    cancelAnimationFrame(this.frame);
    this.running = null;
    this.renderer.media = null;
    this.media?.dispose();
  }

  /**
   * Windows draw no frames while another one covers them. The presentation still
   * has to arrive, or the presenter would be stuck.
   */
  private watch(): void {
    clearTimeout(this.guard);
    if (!this.running && this.settled) return;
    this.guard = setTimeout(() => {
      if (performance.now() - this.lastFrame > STALLED) {
        if (this.running) this.finish();
        else if (!this.settled) this.skipStep();
      } else this.watch();
    }, STALLED);
  }

  get state(): PlayerState {
    const choices = this.doc.flow.edges.filter((e) => e.from === this.current).sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
    return {
      slideId: this.current, choices, moving: this.running !== null, ended: this.ended,
      canGoBack: this.visited.length > 0 || this.ended || this.starts.length > 1,
      animating: !this.settled, step: Math.max(0, this.starts.length - 1), steps: this.timeline(this.current).steps.length - 1,
      media: this.ended ? "none" : (this.media?.state ?? "none"),
    };
  }

  private timeline(slideId: string): Timeline {
    let timeline = this.timelines.get(slideId);
    const slide = this.doc.slides[slideId];
    if (!timeline) this.timelines.set(slideId, (timeline = slide ? buildTimeline(slide, this.doc.slideSize) : { items: [], steps: [{ duration: 0 }] }));
    return timeline;
  }

  /** Returns false when the presentation is over. While something moves, this skips to its end. */
  next(): boolean {
    if (this.ended) return false;
    if (this.running) this.finish();
    else if (!this.settled) this.skipStep();
    else if (this.starts.length < this.timeline(this.current).steps.length) this.beginStep();
    else {
      const edge = defaultEdge(this.doc.flow, this.current);
      if (edge) this.follow(edge);
      else {
        this.ended = true;
        this.media?.stop();
        this.onChange(this.state);
      }
    }
    return true;
  }

  choose(index: number): void {
    const edge = this.running || this.ended ? undefined : this.state.choices[index];
    if (edge) this.follow(edge);
  }

  /** The video or audio button at a place in the window. */
  mediaAt(x: number, y: number): string | null {
    if (this.running || this.ended || !this.media) return null;
    const p = this.renderer.slidePoint(x, y);
    const hit = this.doc.slides[this.current]?.nodes.findLast((n) => {
      if (!isMediaNode(n) || !n.visible || (n.type === "audio" && n.hidden) || this.poses.get(n.id)?.visible === false) return false;
      const { x: lx, y: ly } = toLocal(p, n);
      return lx >= n.x && ly >= n.y && lx <= n.x + n.width && ly <= n.y + n.height;
    });
    return hit?.id ?? null;
  }

  /** Plays or pauses one object, or everything on the slide. */
  toggleMedia(nodeId?: string): void {
    if (this.running || this.ended) return;
    if (nodeId) this.media?.toggle(nodeId);
    else this.media?.toggleAll(this.poses);
  }

  back(): void {
    if (this.running) {
      this.running = null;
      return this.enter(true);
    }
    if (this.ended) {
      this.ended = false;
      return this.play();
    }
    // Takes back one step after the other, then returns to the end of the slide before.
    if (this.starts.length > 1) {
      this.starts.pop();
      return this.skipStep();
    }
    const previous = this.visited.pop();
    if (previous === undefined) return;
    this.current = previous;
    this.enter(true);
  }

  restart(): void {
    const start = this.doc.flow.startSlideId;
    if (!start) return;
    this.running = null;
    this.ended = false;
    this.media?.stop();
    cancelAnimationFrame(this.frame);
    if (this.current !== start) this.visited.push(this.current);
    this.current = start;
    this.enter(false);
  }

  follow(edge: FlowEdge): void {
    cancelAnimationFrame(this.frame);
    const transition: Transition = this.reducedMotion && edge.transition.type !== "none" ? { ...edge.transition, type: "fade", duration: 200 } : edge.transition;
    this.running = { edge, transition, start: null };
    this.media?.leave(transition.duration);
    if (transition.type === "none" || transition.duration === 0) return this.finish();
    this.onChange(this.state);
    this.step(null);
    this.lastFrame = performance.now();
    this.watch();
  }

  private readonly step = (now: number | null): void => {
    const run = this.running;
    if (!run) return;
    this.lastFrame = performance.now();
    // The first frame prepares the incoming slide. Time starts to count after it.
    if (now !== null) run.start ??= now;
    const time = run.start === null || now === null ? 0 : (now - run.start) / run.transition.duration;
    if (time >= 1) return this.finish();
    const { from, to } = run.edge;
    const clock = now ?? performance.now();
    this.renderer.draw({
      doc: this.doc,
      current: from,
      // The next slide waits in its first state until it has arrived.
      poses: new Map([[to, evaluate(this.timeline(to), [], 0)], [from, evaluate(this.timeline(from), this.starts, clock)]]),
      transition: { from, to, frame: evaluateTransition(run.transition, slideRect(this.doc, from), slideRect(this.doc, to), time) },
    });
    this.frame = requestAnimationFrame(this.step);
  };

  private finish(): void {
    if (!this.running) return;
    cancelAnimationFrame(this.frame);
    this.visited.push(this.current);
    this.current = this.running.edge.to;
    this.running = null;
    this.enter(false);
  }

  /** Shows the current slide, either from its beginning or after all of its steps. */
  private enter(finished: boolean): void {
    cancelAnimationFrame(this.frame);
    const now = performance.now();
    const { steps } = this.timeline(this.current);
    this.media?.enter(this.current, this.doc.flow.edges.filter((e) => e.from === this.current).map((e) => e.to));
    this.starts = finished ? steps.map((s) => now - s.duration) : [now];
    if (this.reducedMotion) return this.skipStep();
    this.play();
  }

  private beginStep(): void {
    this.starts.push(performance.now());
    if (this.reducedMotion) this.skipStep();
    else this.play();
  }

  private skipStep(): void {
    const index = this.starts.length - 1;
    this.starts[index] = Math.min(this.starts[index] ?? 0, performance.now() - (this.timeline(this.current).steps[index]?.duration ?? 0));
    this.play();
  }

  private play(): void {
    cancelAnimationFrame(this.frame);
    this.settled = false;
    this.tick(performance.now());
    this.onChange(this.state);
    this.watch();
  }

  /** Draws the current slide, again and again as long as something changes. */
  private readonly tick = (now: number): void => {
    this.lastFrame = performance.now();
    const timeline = this.timeline(this.current);
    const { starts } = this;
    const poses: Poses = evaluate(timeline, starts, now);
    this.poses = poses;
    this.renderer.draw({ doc: this.doc, current: this.current, transition: null, poses: new Map([[this.current, poses]]) });
    this.media?.sync(poses);
    const index = starts.length - 1;
    const wasSettled = this.settled;
    this.settled = now - (starts[index] ?? 0) >= (timeline.steps[index]?.duration ?? 0);
    if (this.settled && !wasSettled) this.onChange(this.state);
    if (this.reducedMotion ? !this.settled : isMoving(timeline, starts, now)) this.frame = requestAnimationFrame(this.tick);
  };
}
