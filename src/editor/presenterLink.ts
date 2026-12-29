/** The side of the presentation that keeps the window of the presenter up to date. */
import { defaultEdge } from "@/engine/flow";
import { createId } from "@/engine/id";
import type { PlanaDocument } from "@/engine/model";
import { platform } from "@/platform";
import type { PlayerState } from "./player";
import { channelName, presenterCommandSchema, type PresenterCommand, type ToPresenter } from "./presenterProtocol";
import { t } from "./settings";
import { slideImage } from "./thumbnails";

const PICTURE_WIDTH = 1280;

export class PresenterLink {
  private readonly id = createId();
  private readonly channel = new BroadcastChannel(channelName(this.id));
  private readonly startedAt = Date.now();
  private readonly sent = new Set<string>();
  private state: PlayerState | null = null;
  private displays = 1;
  private connected = false;

  /** `onCommand` gets everything the link does not handle itself. */
  constructor(private readonly doc: PlanaDocument, private readonly onCommand: (command: PresenterCommand) => void) {
    this.channel.onmessage = (e: MessageEvent<unknown>) => {
      const command = presenterCommandSchema.safeParse(e.data);
      if (!command.success) return;
      const { type } = command.data;
      if (type === "hello") {
        this.connected = true;
        this.sent.clear();
        this.send();
      } else if (type === "swap") platform.presenter.swap().catch(console.warn);
      else {
        if (type === "bye") this.connected = false;
        this.onCommand(command.data);
      }
    };
  }

  /** Has to be called before the presentation fills the screen. False when no window could be opened. */
  async open(): Promise<boolean> {
    const displays = await platform.presenter.open(this.id, t("presenterView"));
    if (displays === null) return false;
    this.displays = displays;
    return true;
  }

  update(state: PlayerState): void {
    this.state = state;
    this.send();
  }

  close(): void {
    this.connected = false;
    this.channel.close();
  }

  private post(message: ToPresenter): void {
    if (this.connected) this.channel.postMessage(message);
  }

  private send(): void {
    const { state, doc } = this;
    if (!state || !this.connected) return;
    // While the camera flies, the presenter already prepares for the slide it flies to.
    const slide = doc.slides[state.slideId];
    if (!slide || state.moving) return;
    const nextId = defaultEdge(doc.flow, slide.id)?.to;
    const next = nextId ? doc.slides[nextId] : undefined;
    this.post({
      type: "state",
      state: {
        slideId: slide.id, name: slide.name, index: doc.slideOrder.indexOf(slide.id), total: doc.slideOrder.length,
        aspect: doc.slideSize.width / doc.slideSize.height, notes: slide.notes, next: next ? { id: next.id, name: next.name } : null,
        step: state.step, steps: state.steps, ended: state.ended, canGoBack: state.canGoBack, media: state.media,
        choices: state.choices.map((e) => doc.slides[e.to]?.name ?? ""), startedAt: this.startedAt, displays: this.displays,
      },
    });
    // Drawing takes some milliseconds, so it waits until nothing moves on the screen of the audience.
    if (state.animating) return;
    for (const s of [slide, next]) if (s) void this.picture(s.id);
  }

  private async picture(slideId: string): Promise<void> {
    const slide = this.doc.slides[slideId];
    if (!slide || this.sent.has(slideId)) return;
    this.sent.add(slideId);
    const data = await slideImage(slide, this.doc, PICTURE_WIDTH, "image/webp").catch(() => null);
    if (data) this.post({ type: "picture", slideId, url: `data:image/webp;base64,${data}` });
    else this.sent.delete(slideId);
  }
}
