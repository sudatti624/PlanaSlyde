/** Plays a presentation. Runs outside of React and draws only while something moves. */
import { defaultEdge } from "@/engine/flow";
import { slideRect } from "@/engine/flowGeometry";
import type { FlowEdge, PlanaDocument, TextNode, Transition } from "@/engine/model";
import { evaluateTransition } from "@/engine/transition";
import { usedAssetIds } from "@/engine/commands";
import type { PlayerRenderer } from "@/renderer/PlayerRenderer";
import { loadFonts } from "@/renderer/text";
import { assetBytes } from "./assets";

export interface PlayerState {
  slideId: string;
  /** Connections to choose from, the default first. */
  choices: readonly FlowEdge[];
  moving: boolean;
  ended: boolean;
  canGoBack: boolean;
}

export class Player {
  private current: string;
  private readonly visited: string[] = [];
  private running: { edge: FlowEdge; transition: Transition; start: number | null } | null = null;
  private ended = false;
  private frame = 0;

  constructor(
    private readonly renderer: PlayerRenderer,
    private readonly doc: PlanaDocument,
    start: string,
    private readonly onChange: (state: PlayerState) => void,
    private readonly reducedMotion: boolean,
  ) {
    this.current = start;
  }

  /** Loads pictures and fonts before the first frame. */
  async prepare(): Promise<void> {
    const images = [...usedAssetIds(this.doc)].map((id) => {
      const info = this.doc.assets[id];
      const bytes = assetBytes(id);
      return info && bytes ? this.renderer.loadTexture(id, bytes, info.mime) : undefined;
    });
    const texts = Object.values(this.doc.slides).flatMap((s) => s.nodes.filter((n): n is TextNode => n.type === "text"));
    await Promise.all([loadFonts(texts), ...images]);
    this.show();
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.running = null;
  }

  get state(): PlayerState {
    const choices = this.doc.flow.edges.filter((e) => e.from === this.current).sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
    return { slideId: this.current, choices, moving: this.running !== null, ended: this.ended, canGoBack: this.visited.length > 0 || this.ended };
  }

  /** Returns false when the presentation is over. While something moves, this skips to its end. */
  next(): boolean {
    if (this.ended) return false;
    if (this.running) this.finish();
    else {
      const edge = defaultEdge(this.doc.flow, this.current);
      if (edge) this.follow(edge);
      else {
        this.ended = true;
        this.onChange(this.state);
      }
    }
    return true;
  }

  choose(index: number): void {
    const edge = this.running || this.ended ? undefined : this.state.choices[index];
    if (edge) this.follow(edge);
  }

  back(): void {
    if (this.running) {
      this.running = null;
      cancelAnimationFrame(this.frame);
    } else if (this.ended) this.ended = false;
    else this.current = this.visited.pop() ?? this.current;
    this.show();
  }

  restart(): void {
    const start = this.doc.flow.startSlideId;
    if (!start) return;
    this.running = null;
    this.ended = false;
    cancelAnimationFrame(this.frame);
    if (this.current !== start) this.visited.push(this.current);
    this.current = start;
    this.show();
  }

  follow(edge: FlowEdge): void {
    const transition: Transition = this.reducedMotion && edge.transition.type !== "none" ? { ...edge.transition, type: "fade", duration: 200 } : edge.transition;
    this.running = { edge, transition, start: null };
    if (transition.type === "none" || transition.duration === 0) return this.finish();
    this.onChange(this.state);
    this.step(null);
  }

  private readonly step = (now: number | null): void => {
    const run = this.running;
    if (!run) return;
    // The first frame prepares the incoming slide. Time starts to count after it.
    if (now !== null) run.start ??= now;
    const time = run.start === null || now === null ? 0 : (now - run.start) / run.transition.duration;
    if (time >= 1) return this.finish();
    const { from, to } = run.edge;
    this.renderer.draw({
      doc: this.doc,
      current: from,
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
    this.show();
  }

  private show(): void {
    this.renderer.draw({ doc: this.doc, current: this.current, transition: null });
    this.onChange(this.state);
  }
}
