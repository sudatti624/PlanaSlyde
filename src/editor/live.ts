/** Keeps other programs on this computer up to date about the presentation, and carries out their commands. */
import { createStore } from "zustand/vanilla";
import { usedAssetIds } from "@/engine/commands";
import { isImageAsset } from "@/engine/media";
import type { PlanaDocument } from "@/engine/model";
import { EXTENSIONS } from "@/engine/serialize";
import { platform, type LiveBridge, type LiveCommand, type LiveStatus } from "@/platform";
import { assetBytes } from "./assets";
import { currentDocument, documentStore } from "./documentStore";
import { editorStore, present } from "./editorStore";
import type { LiveMessage } from "./liveProtocol";
import type { Player, PlayerState } from "./player";
import { settingsStore } from "./settings";

export const liveStore = createStore<{ status: LiveStatus | null }>()(() => ({ status: null }));
export const setLiveStatus = (status: LiveStatus) => liveStore.setState({ status });

/** Set while a presentation runs. */
let control: ((command: LiveCommand) => void) | null = null;
export const setLiveControl = (handler: ((command: LiveCommand) => void) | null) => {
  control = handler;
};

/** Whether the presentation should leave the screen alone, because it is shown elsewhere. */
export const staysInWindow = () => liveStore.getState().status?.running === true && settingsStore.getState().liveWindow;

export function startLive(bridge: LiveBridge | null = platform.live): void {
  if (!bridge) return;
  bridge.listen((command) => {
    if (control) control(command);
    // Nothing starts behind a question to the user.
    else if (command.type === "start" && editorStore.getState().screen === "editor" && !editorStore.getState().confirm && currentDocument(documentStore.getState())) present(null);
  });
  bridge.ready().then(setLiveStatus, console.warn);
}

/** Pictures that the backend already has. */
const handedOver = new Set<string>();

/** Shows one presentation to the other programs. */
export class LiveLink {
  private closed = false;
  private ready = false;
  private pending = false;

  private constructor(private readonly bridge: LiveBridge, private readonly doc: PlanaDocument, private readonly player: Player) {
    this.open().catch(console.warn);
  }

  static open(doc: PlanaDocument, player: Player): LiveLink | null {
    return platform.live && liveStore.getState().status?.running ? new LiveLink(platform.live, doc, player) : null;
  }

  private async open(): Promise<void> {
    const { doc, bridge } = this;
    // The summary does not have to wait for the pictures.
    this.update();
    const used = usedAssetIds(doc);
    for (const id of used) {
      const info = doc.assets[id];
      const bytes = assetBytes(id);
      if (!info || !isImageAsset(info) || !bytes || handedOver.has(id)) continue;
      await bridge.picture(`${id}.${EXTENSIONS[info.mime]}`, bytes);
      handedOver.add(id);
      if (this.closed) return;
    }
    const { liveTransparent, liveSound } = settingsStore.getState();
    // Notes are for the presenter only.
    const slides = Object.fromEntries(Object.entries(doc.slides).map(([id, s]) => [id, { ...s, notes: "" }]));
    const assets = Object.fromEntries(Object.entries(doc.assets).filter(([id]) => used.has(id)));
    const message: LiveMessage = { type: "document", document: { ...doc, slides, assets }, options: { transparent: liveTransparent, sound: liveSound } };
    await bridge.document(JSON.stringify(message));
    this.ready = true;
    this.update();
  }

  /** Several changes at once become one message. */
  update(): void {
    if (this.pending) return;
    this.pending = true;
    queueMicrotask(() => {
      this.pending = false;
      if (this.closed) return;
      const cue: LiveMessage = { type: "cue", cue: this.player.cue };
      this.bridge.cue(this.ready ? JSON.stringify(cue) : null, JSON.stringify(summary(this.doc, this.player.state))).catch(console.warn);
    });
  }

  close(): void {
    this.closed = true;
    void this.bridge.document(null).then(() => this.bridge.cue(null, null)).catch(console.warn);
  }
}

/** For control panels. Numbers start at 1. */
function summary(doc: PlanaDocument, state: PlayerState) {
  return {
    type: "status", presenting: true, title: doc.title,
    slide: { number: doc.slideOrder.indexOf(state.slideId) + 1, name: doc.slides[state.slideId]?.name ?? "" }, slides: doc.slideOrder.length,
    step: state.step, steps: state.steps, moving: state.moving, ended: state.ended, canGoBack: state.canGoBack, media: state.media,
    choices: state.choices.map((e, i) => ({ number: i + 1, name: doc.slides[e.to]?.name ?? "" })),
  };
}
