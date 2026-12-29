/** The page for OBS and other programs: follows the presentation, without any controls. */
import { assetBytes, registerAsset } from "./editor/assets";
import { BAD_KEY, liveMessageSchema, type LiveMessage } from "./editor/liveProtocol";
import { Player, type Cue } from "./editor/player";
import { isImageAsset } from "./engine/media";
import type { AssetInfo } from "./engine/model";
import { EXTENSIONS } from "./engine/serialize";
import { PlayerRenderer } from "./renderer/PlayerRenderer";

const RETRY = 2000;

type Opened = Extract<LiveMessage, { type: "document" }>;

class Show {
  private readonly canvas = document.createElement("canvas");
  private cue: Cue | null = null;
  private renderer: PlayerRenderer | null = null;
  private player: Player | null = null;
  private closed = false;
  private readonly fit = () => this.renderer?.resize(window.innerWidth, window.innerHeight);

  constructor(private readonly opened: Opened, private readonly key: string) {
    // The page also has the empty root of the editor.
    Object.assign(this.canvas.style, { display: "none", position: "fixed", inset: "0" });
    document.body.append(this.canvas);
    this.open().catch(console.error);
  }

  private readonly urlOf = (info: AssetInfo) => `/files/${info.id}.${EXTENSIONS[info.mime]}?key=${this.key}`;

  private async open(): Promise<void> {
    const { document: doc, options } = this.opened;
    const [renderer] = await Promise.all([
      PlayerRenderer.create(this.canvas, options.transparent),
      ...Object.values(doc.assets).filter(isImageAsset).map(async (info) => {
        const response = await fetch(this.urlOf(info));
        if (response.ok) registerAsset(info, new Uint8Array(await response.arrayBuffer()));
      }),
    ]);
    if (this.closed) return renderer.destroy();
    this.renderer = renderer;
    this.fit();
    window.addEventListener("resize", this.fit);
    const player = new Player(renderer, doc, doc.slideOrder[0] ?? "", (state) => {
      document.documentElement.dataset.slide = state.slideId;
      document.documentElement.dataset.step = String(state.step);
      document.documentElement.dataset.moving = String(state.moving);
      document.documentElement.dataset.media = state.media;
      // After the end there is nothing to see.
      this.canvas.style.display = state.ended ? "none" : "block";
    }, {
      reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      transparent: options.transparent,
      sources: { urlOf: this.urlOf, bytesOf: assetBytes, muted: !options.sound },
    });
    await player.load();
    if (this.closed) return;
    this.player = player;
    if (this.cue) player.apply(this.cue);
  }

  apply(cue: Cue): void {
    this.cue = cue;
    this.player?.apply(cue);
  }

  close(): void {
    this.closed = true;
    window.removeEventListener("resize", this.fit);
    this.player?.dispose();
    this.renderer?.destroy();
    this.canvas.remove();
    for (const name of ["slide", "step", "moving", "media"]) document.documentElement.removeAttribute(`data-${name}`);
  }
}

export function startLive(): void {
  const key = window.location.hash.slice(1);
  // The style sheet of the editor colors the page.
  for (const { style } of [document.documentElement, document.body]) Object.assign(style, { background: "transparent", overflow: "hidden", margin: "0" });
  document.title = "PlanaSlyde Live";
  let show: Show | null = null;
  const clear = () => {
    show?.close();
    show = null;
  };

  const connect = () => {
    const socket = new WebSocket(`ws://${window.location.host}/ws`);
    socket.onopen = () => socket.send(JSON.stringify({ type: "hello", key }));
    socket.onmessage = (e: MessageEvent<string>) => {
      const message = liveMessageSchema.safeParse(JSON.parse(e.data));
      if (!message.success) return console.error(message.error);
      if (message.data.type === "cue") return show?.apply(message.data.cue);
      clear();
      if (message.data.type === "document") show = new Show(message.data, key);
    };
    socket.onclose = (e) => {
      // Rather nothing than a picture that stands still.
      clear();
      // A new key means a new address, which loads the page again.
      if (e.code === BAD_KEY) console.warn("The key of this address is not valid any more");
      else setTimeout(connect, RETRY);
    };
  };
  connect();
}
