import { AArrowDown, AArrowUp, ArrowLeft, ArrowLeftRight, ArrowRight, Pause, Play, RotateCcw, X } from "lucide-react";
import { Tooltip } from "radix-ui";
import { useEffect, useRef, useState } from "react";
import { channelName, toPresenterSchema, type PresenterCommand, type PresenterState } from "@/editor/presenterProtocol";
import { useSettings, useT } from "../hooks";
import { Button, IconButton } from "../primitives/Button";
import { cn } from "../primitives/cn";
import { BACK_KEYS, MEDIA_KEY, NEXT_KEYS } from "./keys";

const pad = (n: number) => String(n).padStart(2, "0");
function duration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const rest = `${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
  return s >= 3600 ? `${Math.floor(s / 3600)}:${rest}` : rest;
}

function useNow(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, []);
  return now;
}

function Clock({ startedAt }: { startedAt: number }) {
  const t = useT();
  const language = useSettings((s) => s.language);
  const now = useNow();
  /** The start moves on while the watch is stopped. */
  const [start, setStart] = useState(startedAt);
  const [pausedAt, setPausedAt] = useState<number | null>(null);
  const toggle = () => {
    if (pausedAt === null) return setPausedAt(Date.now());
    setStart(start + Date.now() - pausedAt);
    setPausedAt(null);
  };
  return (
    <div className="flex items-center gap-1">
      <span role="timer" aria-label={t("elapsed")} className="mr-2 text-3xl font-semibold tabular-nums">{duration((pausedAt ?? now) - start)}</span>
      <IconButton icon={pausedAt === null ? Pause : Play} label={t(pausedAt === null ? "timerPause" : "timerResume")} onClick={toggle} />
      <IconButton icon={RotateCcw} label={t("timerReset")} onClick={() => {
        setStart(Date.now());
        setPausedAt((p) => (p === null ? null : Date.now()));
      }} />
      <time className="ml-3 text-ink-soft tabular-nums">{new Date(now).toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit" })}</time>
    </div>
  );
}

function Picture({ url, aspect, label, className }: { url: string | undefined; aspect: number; label: string; className?: string }) {
  return (
    <div className={cn("min-h-0 overflow-hidden rounded-2xl bg-field", className)} style={{ aspectRatio: aspect }}>
      {url && <img src={url} alt={label} className="size-full object-contain" />}
    </div>
  );
}

const NOTE_SIZES = [14, 16, 18, 22, 26, 32, 40, 52];

/** Runs in a window of its own and knows only what the presentation tells it. */
export function PresenterView({ id }: { id: string }) {
  const t = useT();
  const channel = useRef<BroadcastChannel>(null);
  const [state, setState] = useState<PresenterState | null>(null);
  const [pictures, setPictures] = useState<Readonly<Record<string, string>>>({});
  const [size, setSize] = useState(3);
  const send = (command: PresenterCommand) => channel.current?.postMessage(command);

  useEffect(() => {
    const c = new BroadcastChannel(channelName(id));
    channel.current = c;
    const post = (command: PresenterCommand) => c.postMessage(command);
    c.onmessage = (e: MessageEvent<unknown>) => {
      const message = toPresenterSchema.safeParse(e.data);
      if (!message.success) return;
      if (message.data.type === "state") setState(message.data.state);
      else {
        const { slideId, url } = message.data;
        setPictures((p) => ({ ...p, [slideId]: url }));
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      // Buttons reached with Tab keep their keys.
      const onButton = document.activeElement?.matches("button:focus-visible") && (e.key === " " || e.key === "Enter");
      if (onButton || e.repeat) return;
      if (e.key === "Escape") post({ type: "end" });
      else if (NEXT_KEYS.has(e.key)) post({ type: "next" });
      else if (BACK_KEYS.has(e.key)) post({ type: "back" });
      else if (e.key === "Home") post({ type: "restart" });
      else if (e.key.toLowerCase() === MEDIA_KEY) post({ type: "media" });
      else if (/^[1-9]$/.test(e.key)) post({ type: "choose", index: Number(e.key) - 1 });
      else return;
      e.preventDefault();
    };
    const onLeave = () => post({ type: "bye" });
    window.addEventListener("keydown", onKey);
    window.addEventListener("pagehide", onLeave);
    post({ type: "hello" });
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pagehide", onLeave);
      c.close();
    };
  }, [id]);

  if (!state) return <div className="h-full bg-app" />;
  const { next } = state;
  return (
    <Tooltip.Provider delayDuration={450}>
      <main className="grid h-full grid-cols-[minmax(0,3fr)_minmax(0,2fr)] grid-rows-[auto_minmax(0,1fr)_auto] gap-x-6 gap-y-4 bg-app p-5 text-ink">
        <header className="col-span-2 flex items-center justify-between">
          <Clock startedAt={state.startedAt} />
          <div className="flex items-center gap-2">
            {state.displays > 1 && <Button onClick={() => send({ type: "swap" })}><ArrowLeftRight aria-hidden />{t("swapDisplays")}</Button>}
            <Button variant="danger" onClick={() => send({ type: "end" })}><X aria-hidden />{t("endPresentation")}</Button>
          </div>
        </header>
        <section aria-label={t("currentSlide")} className="flex min-h-0 flex-col gap-3">
          <div className="grid min-h-0 flex-1 place-items-center">
            {state.ended ? <p className="text-ink-soft">{t("presentationEnd")}</p> : <Picture url={pictures[state.slideId]} aspect={state.aspect} label={state.name} className="max-h-full w-full" />}
          </div>
          <p className="flex items-baseline gap-3">
            <span className="font-semibold">{state.name}</span>
            {state.steps > 0 && <span className="text-ink-soft tabular-nums">{t("stepOf", { n: state.step, total: state.steps })}</span>}
          </p>
        </section>
        <section className="flex min-h-0 flex-col gap-4">
          <div aria-label={t("nextSlide")} role="group">
            <h2 className="mb-2 text-ink-soft">{next ? `${t("nextSlide")}: ${next.name}` : t("lastSlide")}</h2>
            {next && <Picture url={pictures[next.id]} aspect={state.aspect} label={next.name} className="w-3/5" />}
          </div>
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex items-center justify-between">
              <h2 className="text-ink-soft">{t("notes")}</h2>
              <span className="flex">
                <IconButton icon={AArrowDown} label={t("fontSmaller")} disabled={size === 0} onClick={() => setSize(size - 1)} />
                <IconButton icon={AArrowUp} label={t("fontLarger")} disabled={size === NOTE_SIZES.length - 1} onClick={() => setSize(size + 1)} />
              </span>
            </div>
            <div key={state.slideId} data-testid="notes" className="min-h-0 flex-1 overflow-y-auto leading-relaxed whitespace-pre-wrap select-text" style={{ fontSize: NOTE_SIZES[size] }}>
              {state.notes || <span className="text-base text-ink-soft">{t("notesNone")}</span>}
            </div>
          </div>
        </section>
        <footer className="col-span-2 flex items-center justify-center gap-3">
          {state.choices.length > 1 && !state.ended && state.choices.map((name, i) => (
            <Button key={i} variant="soft" onClick={() => send({ type: "choose", index: i })}><kbd className="font-sans opacity-60">{i + 1}</kbd>{name}</Button>
          ))}
          {state.media !== "none" && <Button variant="soft" className="h-12" title="K" onClick={() => send({ type: "media" })}>{state.media === "playing" ? <Pause aria-hidden /> : <Play aria-hidden />}{t(state.media === "playing" ? "mediaPause" : "mediaPlay")}</Button>}
          <Button variant="soft" className="h-12 w-28" aria-label={t("previousSlide")} disabled={!state.canGoBack} onClick={() => send({ type: "back" })}><ArrowLeft aria-hidden /></Button>
          <span className="min-w-20 text-center text-lg tabular-nums">{state.index + 1} / {state.total}</span>
          <Button variant="primary" className="h-12 w-28" aria-label={t("nextSlide")} onClick={() => send({ type: "next" })}><ArrowRight aria-hidden /></Button>
        </footer>
      </main>
    </Tooltip.Provider>
  );
}
