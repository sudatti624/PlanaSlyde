/** Plays a presentation. Runs outside of React and draws only while something moves. */
import { buildTimeline, evaluate, isMoving, type Poses, type Timeline } from "@/engine/animation";
import { edgeById, lastSlide, linkEdge, withHidden, withToggles } from "@/engine/links";
import { defaultEdge } from "@/engine/flow";
import { slideRect } from "@/engine/flowGeometry";
import type { FlowEdge, NodeAction, PlanaDocument, Transition } from "@/engine/model";
import { textsOf } from "@/engine/table";
import { evaluateTransition } from "@/engine/transition";
import { usedAssetIds } from "@/engine/commands";
import { toLocal } from "@/engine/geometry";
import { isImageAsset, isMediaNode } from "@/engine/media";
import { MediaStage, type ClipState, type MediaSources, type MediaState } from "@/renderer/MediaStage";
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

/** Where a presentation stands, so that another window can show the same. */
export interface Cue {
  /** Counts the slides that were entered. */
  entry: number;
  slideId: string;
  /** Animation steps that have begun, with the automatic one. */
  steps: number;
  settled: boolean;
  ended: boolean;
  /** The connection on its way. */
  edgeId: string | null;
  /** Counts how often something was cut short. */
  skips: number;
  media: Record<string, ClipState>;
  /** What buttons have shown and hidden. */
  toggles: Record<string, boolean>;
  /** Milliseconds since the epoch. */
  at: number;
}

export interface PlayerOptions {
  reducedMotion: boolean;
  /** Null leaves videos still. */
  sources?: MediaSources | null;
  transparent?: boolean;
}

export const localSources: MediaSources = { urlOf: mediaUrl, bytesOf: assetBytes };

export class Player {
  private readonly doc: PlanaDocument;
  private readonly waiting: ReadonlyMap<string, ReadonlySet<string>>;
  /** What buttons have shown and hidden on the current slide. */
  private toggles = new Map<string, boolean>();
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
  private readonly reducedMotion: boolean;
  private readonly transparent: boolean;
  private entry = 0;
  private skips = 0;
  /** While a slide is entered, its parts do not fit together yet. */
  private entering = false;

  constructor(
    private readonly renderer: PlayerRenderer,
    doc: PlanaDocument,
    start: string,
    private readonly onChange: (state: PlayerState) => void,
    { reducedMotion, sources = localSources, transparent = false }: PlayerOptions,
  ) {
    const { doc: played, waiting } = withHidden(doc);
    this.doc = played;
    this.waiting = waiting;
    this.current = start;
    this.reducedMotion = reducedMotion;
    this.transparent = transparent;
    if (!sources) return;
    this.media = new MediaStage(this.doc, sources);
    this.media.onFrame = () => renderer.invalidate();
    this.media.onChange = () => {
      if (!this.entering) this.onChange(this.state);
    };
    renderer.media = this.media;
  }

  /** `finished` shows the first slide after its animations. */
  async prepare(finished = false): Promise<void> {
    await this.load();
    this.enter(finished);
  }

  /** Loads pictures and fonts before the first frame. */
  async load(): Promise<void> {
    const images = [...usedAssetIds(this.doc)].map((id) => {
      const info = this.doc.assets[id];
      const bytes = assetBytes(id);
      return info && isImageAsset(info) && bytes ? this.renderer.loadTexture(id, bytes, info.mime) : undefined;
    });
    const texts = Object.values(this.doc.slides).flatMap((s) => textsOf(s.nodes));
    await Promise.all([loadFonts(texts), ...images]);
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
    if (this.running) {
      this.skips++;
      this.finish();
    } else if (!this.settled) {
      this.skips++;
      this.skipStep();
    }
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

  /** What a click at a place in the window would do. */
  targetAt(x: number, y: number): { media: string } | { action: NodeAction } | null {
    if (this.running || this.ended) return null;
    const p = this.renderer.slidePoint(x, y);
    const hit = this.doc.slides[this.current]?.nodes.findLast((n) => {
      const plays = this.media !== null && isMediaNode(n) && !(n.type === "audio" && n.hidden);
      if (!(n.action || plays) || !n.visible || this.poses.get(n.id)?.visible === false) return false;
      const { x: lx, y: ly } = toLocal(p, n);
      return lx >= n.x && ly >= n.y && lx <= n.x + n.width && ly <= n.y + n.height;
    });
    return !hit ? null : hit.action ? { action: hit.action } : { media: hit.id };
  }

  /** Returns false when the presentation is over. Addresses are up to the caller. */
  act(action: NodeAction): boolean {
    if (this.running || this.ended) return true;
    if (action.type === "toggle") {
      const nodes = new Map(this.doc.slides[this.current]?.nodes.map((n) => [n.id, n]));
      for (const id of action.nodes) {
        const node = nodes.get(id);
        if (node) this.toggles.set(id, !(node.visible && this.poses.get(id)?.visible !== false));
      }
      this.play();
    } else if (action.type === "slide") this.linkTo(action.slide);
    else if (action.type === "go") {
      if (action.to === "end") return false;
      if (action.to === "first") this.linkTo(this.doc.flow.startSlideId);
      else if (action.to === "last") this.linkTo(lastSlide(this.doc));
      else if (action.to === "next") {
        const edge = defaultEdge(this.doc.flow, this.current);
        if (!edge) return false;
        this.follow(edge);
      } else this.leaveBack();
    }
    return true;
  }

  private linkTo(slideId: string | null): void {
    const edge = slideId === null ? null : linkEdge(this.doc, this.current, slideId);
    if (edge) this.follow(edge);
    else if (slideId === this.current) this.enter(false);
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
    this.leaveBack();
  }

  /** To the end of the slide before. */
  private leaveBack(): void {
    const previous = this.visited.pop();
    if (previous === undefined) return;
    this.current = previous;
    this.enter(true);
  }

  restart(): void {
    const start = this.doc.flow.startSlideId;
    if (start) this.goTo(start);
  }

  /** Shows a slide without a transition. */
  goTo(slideId: string): void {
    if (!this.doc.slides[slideId]) return;
    this.running = null;
    this.ended = false;
    this.media?.stop();
    cancelAnimationFrame(this.frame);
    if (this.current !== slideId) this.visited.push(this.current);
    this.current = slideId;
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
      poses: new Map([[to, withToggles(evaluate(this.timeline(to), [], 0), new Map([...(this.waiting.get(to) ?? [])].map((id) => [id, false])))], [from, withToggles(evaluate(this.timeline(from), this.starts, clock), this.toggles)]]),
      transition: { from, to, frame: evaluateTransition(run.transition, slideRect(this.doc, from), slideRect(this.doc, to), time, this.transparent) },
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
    const { steps } = this.timeline(this.current);
    this.entry++;
    this.show(finished ? steps.length : 1, finished);
  }

  /** Shows the current slide with some of its steps, all of them finished or the last one from its beginning. */
  private show(count: number, finished: boolean): void {
    cancelAnimationFrame(this.frame);
    const now = performance.now();
    this.entering = true;
    this.media?.enter(this.current, this.doc.flow.edges.filter((e) => e.from === this.current).map((e) => e.to));
    this.entering = false;
    this.toggles = new Map([...(this.waiting.get(this.current) ?? [])].map((id) => [id, false]));
    this.starts = this.startsOf(count, finished, now);
    if (this.reducedMotion) return this.skipStep();
    this.play();
  }

  private startsOf(count: number, finished: boolean, now = performance.now()): number[] {
    return this.timeline(this.current).steps.slice(0, Math.max(1, count)).map((s, i, all) => (finished || i < all.length - 1 ? now - s.duration : now));
  }

  get cue(): Cue {
    return {
      entry: this.entry, slideId: this.current, steps: this.starts.length, settled: this.settled, ended: this.ended,
      edgeId: this.running?.edge.id ?? null, skips: this.skips, media: this.media?.states ?? {}, toggles: Object.fromEntries(this.toggles), at: Date.now(),
    };
  }

  /** Follows the player of another window. Movements run by themselves here, so a cue only corrects what differs. */
  apply(cue: Cue): void {
    const skipped = cue.skips !== this.skips;
    this.skips = cue.skips;
    if (this.running) {
      const { edge } = this.running;
      if (cue.edgeId === edge.id && cue.entry === this.entry) return;
      // The other window is a little ahead.
      if (!skipped && cue.entry === this.entry + 1 && cue.slideId === edge.to && !cue.ended && cue.edgeId === null && cue.steps === 1) return;
      this.finish();
    }
    if (cue.entry !== this.entry || cue.slideId !== this.current) {
      if (!this.doc.slides[cue.slideId]) return;
      this.entry = cue.entry;
      this.current = cue.slideId;
      this.ended = cue.ended;
      this.show(cue.steps, cue.settled);
    } else if (cue.steps === this.starts.length + 1) {
      if (!this.settled) this.skipStep();
      this.beginStep();
    } else if (cue.steps !== this.starts.length) {
      this.starts = this.startsOf(cue.steps, true);
      this.play();
    } else if (skipped && !this.settled) this.skipStep();
    const toggles = Object.entries(cue.toggles);
    if (toggles.length !== this.toggles.size || toggles.some(([id, visible]) => this.toggles.get(id) !== visible)) {
      this.toggles = new Map(toggles);
      this.play();
    }
    if (cue.ended !== this.ended) {
      this.ended = cue.ended;
      if (!cue.ended) this.play();
    }
    if (cue.ended) {
      this.media?.stop();
      return this.onChange(this.state);
    }
    const edge = edgeById(this.doc, cue.edgeId);
    if (edge) this.follow(edge);
    else this.media?.match(cue.media, Math.max(0, Date.now() - cue.at));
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
    const poses = withToggles(evaluate(timeline, starts, now), this.toggles);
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
