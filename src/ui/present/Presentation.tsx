import { composeDocument } from "@/engine/masters";
import { ArrowLeft, ArrowRight, NotebookText, Pause, Play, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { currentDocument, documentStore } from "@/editor/documentStore";
import { editorStore, notify, type PresentingState } from "@/editor/editorStore";
import { LiveLink, setLiveControl, staysInWindow } from "@/editor/live";
import { Player, type PlayerState } from "@/editor/player";
import { PresenterLink } from "@/editor/presenterLink";
import type { PresenterCommand } from "@/editor/presenterProtocol";
import { settingsStore } from "@/editor/settings";
import type { PlanaDocument } from "@/engine/model";
import { platform, type LiveCommand } from "@/platform";
import { PlayerRenderer } from "@/renderer/PlayerRenderer";
import { useEditor, useT } from "../hooks";
import { cn } from "../primitives/cn";
import { BACK_KEYS, MEDIA_KEY, NEXT_KEYS } from "./keys";

const exit = () => editorStore.setState({ presenting: null });
const IDLE_MS = 2200;
const PREVIEW_HOLD_MS = 700;

export function Presentation() {
  const presenting = useEditor((s) => s.presenting);
  const raw = currentDocument(documentStore.getState());
  const doc = raw && composeDocument(raw);
  return presenting && doc ? <Stage key={`${presenting.slideId}:${presenting.edgeId}`} presenting={presenting} doc={doc} /> : null;
}

/** Covers the whole window. The document is fixed for as long as it is open. */
function Stage({ presenting, doc }: { presenting: PresentingState; doc: PlanaDocument }) {
  const t = useT();
  const host = useRef<HTMLDivElement>(null);
  const player = useRef<Player | null>(null);
  const [state, setState] = useState<PlayerState | null>(null);
  const [active, setActive] = useState(false);
  const { slideId, edgeId } = presenting;
  const link = useRef<PresenterLink | null>(null);
  const live = useRef<LiveLink | null>(null);
  const [presenterOpen, setPresenterOpen] = useState(false);

  /** What the presenter view and other programs ask for. */
  const carryOut = (command: LiveCommand) => {
    const p = player.current;
    if (command.type === "end") exit();
    else if (command.type === "next") {
      if (p && !p.next()) exit();
    } else if (command.type === "back") p?.back();
    else if (command.type === "restart") p?.restart();
    else if (command.type === "media") p?.toggleMedia();
    else if (command.type === "choose") p?.choose(command.number - 1);
    else if (command.type === "goTo") p?.goTo(doc.slideOrder[command.number - 1] ?? "");
  };

  const openPresenter = async (signal?: AbortSignal) => {
    const opened = new PresenterLink(doc, (command: PresenterCommand) => {
      if (command.type === "bye") {
        // Closed by the presenter. The presentation goes on and the window can be opened again.
        if (link.current === opened) link.current = null;
        opened.close();
        setPresenterOpen(false);
      } else if (command.type === "choose") carryOut({ type: "choose", number: command.index + 1 });
      else if (command.type !== "hello" && command.type !== "swap") carryOut({ type: command.type });
    });
    link.current = opened;
    const done = await opened.open().catch((e: unknown) => {
      console.warn(e);
      return false;
    });
    if (signal?.aborted) return;
    if (done) {
      setPresenterOpen(true);
      if (player.current) opened.update(player.current.state);
    } else {
      opened.close();
      link.current = null;
      notify("presenterView", "errPresenter");
    }
  };

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    element.focus();
    const canvas = document.createElement("canvas");
    canvas.className = "absolute inset-0";
    element.prepend(canvas);
    const abort = new AbortController();
    const { signal } = abort;
    let cleanup: (() => void) | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let start: ReturnType<typeof setTimeout> | undefined;
    const edge = doc.flow.edges.find((e) => e.id === edgeId);

    PlayerRenderer.create(canvas).then(
      async (renderer) => {
        if (signal.aborted) return renderer.destroy();
        const onChange = (next: PlayerState) => {
          setState(next);
          link.current?.update(next);
          live.current?.update();
          // A preview closes by itself after its only transition.
          if (edge && !next.moving && !next.animating && next.slideId === edge.to) timer = setTimeout(exit, PREVIEW_HOLD_MS);
        };
        const p = new Player(renderer, doc, slideId, onChange, { reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches, ...(edge && { sources: null }) });
        const observer = new ResizeObserver(([entry]) => entry && renderer.resize(entry.contentRect.width, entry.contentRect.height));
        observer.observe(element);
        renderer.resize(element.clientWidth, element.clientHeight);
        cleanup = () => {
          observer.disconnect();
          p.dispose();
          renderer.destroy();
        };
        await p.prepare(edge !== undefined);
        if (signal.aborted) return;
        player.current = p;
        if (!edge) live.current = LiveLink.open(doc, p);
        if (import.meta.env.DEV || "__TAURI_INTERNALS__" in window) Object.assign(window, { __planaPlayer: renderer });
        if (edge) timer = setTimeout(() => p.follow(edge), 250);
      },
    ).catch((e: unknown) => {
      console.error(e);
      notify("errPresent", "errRenderer");
      exit();
    });

    const onKey = (e: KeyboardEvent) => {
      // Nothing behind the presentation may react to keys.
      e.stopImmediatePropagation();
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      if (e.key === "Escape") return exit();
      const p = player.current;
      if (!p || edge) return;
      if (NEXT_KEYS.has(e.key)) {
        if (!e.repeat && !p.next()) exit();
      } else if (BACK_KEYS.has(e.key)) p.back();
      else if (e.key === "Home") p.restart();
      else if (e.key.toLowerCase() === MEDIA_KEY) p.toggleMedia();
      else if (/^[1-9]$/.test(e.key)) p.choose(Number(e.key) - 1);
    };
    window.addEventListener("keydown", onKey, { signal, capture: true });

    if (!edgeId) {
      setLiveControl(carryOut);
      // Browsers leave the full screen on Escape without reporting the key.
      let entered = false;
      document.addEventListener("fullscreenchange", () => {
        if (document.fullscreenElement) entered = true;
        else if (entered) exit();
      }, { signal });
      // On the next turn, so that nothing opens for an effect that is undone at once.
      start = setTimeout(() => {
        const ready = settingsStore.getState().presenterView ? openPresenter(signal) : Promise.resolve();
        // The window may move to another display first.
        void ready.then(() => (signal.aborted || staysInWindow() ? undefined : platform.setFullscreen(true))).catch(console.warn);
      });
    }
    return () => {
      abort.abort();
      clearTimeout(timer);
      player.current = null;
      cleanup?.();
      canvas.remove();
      clearTimeout(start);
      link.current?.close();
      link.current = null;
      live.current?.close();
      live.current = null;
      if (!edgeId) setLiveControl(null);
      if (!edgeId) void platform.setFullscreen(false).catch(console.warn).then(() => platform.presenter.close()).catch(console.warn);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- openPresenter and carryOut only use refs, setters and the document.
  }, [doc, slideId, edgeId]);

  // The pointer and the controls disappear while nobody uses them.
  const idle = useRef<ReturnType<typeof setTimeout>>(undefined);
  const wake = () => {
    setActive(true);
    clearTimeout(idle.current);
    idle.current = setTimeout(() => setActive(false), IDLE_MS);
  };
  useEffect(() => () => clearTimeout(idle.current), []);

  const index = state ? doc.slideOrder.indexOf(state.slideId) : 0;
  const button = "grid h-9 min-w-9 place-items-center rounded-full px-2.5 text-white transition-colors hover:bg-white/15 disabled:opacity-35 [&_svg]:size-[18px]";
  const next = () => {
    if (player.current && !edgeId && !player.current.next()) exit();
  };
  return (
    <div
      ref={host}
      role="dialog"
      aria-modal="true"
      aria-label={t("presentation")}
      tabIndex={-1}
      data-slide={state?.slideId}
      data-moving={state?.moving}
      data-animating={state?.animating}
      data-step={state?.step}
      className={cn("fixed inset-0 z-50 overflow-hidden bg-black outline-none", !active && "cursor-none")}
      data-media={state?.media}
      onPointerMove={(e) => {
        if (e.movementX === 0 && e.movementY === 0) return;
        wake();
        e.currentTarget.style.cursor = !edgeId && player.current?.targetAt(e.clientX, e.clientY) ? "pointer" : "";
      }}
      onClick={(e) => {
        const target = edgeId ? null : player.current?.targetAt(e.clientX, e.clientY);
        if (!target) next();
        else if ("media" in target) player.current?.toggleMedia(target.media);
        else if (target.action.type === "url") platform.openUrl(target.action.url).catch(() => notify("errLink", "errLinkDetail"));
        else if (!player.current?.act(target.action)) exit();
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        if (!edgeId) player.current?.back();
      }}
    >
      {state?.ended && <p className="absolute inset-0 grid place-items-center bg-black text-lg text-white/70">{t("presentationEnd")}</p>}
      <p aria-live="polite" className="sr-only">{state && !state.moving ? doc.slides[state.slideId]?.name : ""}</p>
      {!edgeId && (
        <div
          className={cn("absolute bottom-6 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full bg-[#1b1530]/85 p-1.5 text-sm text-white shadow-float transition-opacity", active ? "opacity-100" : "pointer-events-none opacity-0")}
          onClick={(e) => e.stopPropagation()}
        >
          <button type="button" tabIndex={-1} className={button} aria-label={t("previousSlide")} disabled={!state?.canGoBack} onClick={() => player.current?.back()}><ArrowLeft aria-hidden /></button>
          <span className="min-w-14 text-center tabular-nums">{index + 1} / {doc.slideOrder.length}</span>
          <button type="button" tabIndex={-1} className={button} aria-label={t("nextSlide")} onClick={next}><ArrowRight aria-hidden /></button>
          {state && !state.ended && state.choices.length > 1 && state.choices.map((e, i) => (
            <button key={e.id} type="button" tabIndex={-1} className={cn(button, "flex max-w-48 items-center gap-2")} onClick={() => player.current?.choose(i)}>
              <kbd className="font-sans opacity-60">{i + 1}</kbd><span className="truncate">{doc.slides[e.to]?.name}</span>
            </button>
          ))}
          {state && state.media !== "none" && <button type="button" tabIndex={-1} className={button} aria-label={t(state.media === "playing" ? "mediaPause" : "mediaPlay")} title="K" onClick={() => player.current?.toggleMedia()}>{state.media === "playing" ? <Pause aria-hidden /> : <Play aria-hidden />}</button>}
          {!presenterOpen && <button type="button" tabIndex={-1} className={button} aria-label={t("presenterOpen")} title={t("presenterOpen")} onClick={() => void openPresenter()}><NotebookText aria-hidden /></button>}
          <button type="button" tabIndex={-1} className={button} aria-label={t("endPresentation")} onClick={exit}><X aria-hidden /></button>
        </div>
      )}
    </div>
  );
}
