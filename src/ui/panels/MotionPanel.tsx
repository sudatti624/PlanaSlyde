import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ChevronDown, ChevronUp, Diamond, ChartNoAxesGantt, Play, Plus, Repeat, Square, Trash2, X } from "lucide-react";
import { DropdownMenu, Switch } from "radix-ui";
import { useMemo, useState } from "react";
import { useStore } from "zustand";
import { addAnimation, expandToKeyframes, moveAnimation, playAnimation, removeAnimation, setPreset, updateAnimation } from "@/editor/animationActions";
import { animationPreview, playAnimations, stopAnimationPreview } from "@/editor/animationPreview";
import { selectAnimation } from "@/editor/editorStore";
import { updateSettings } from "@/editor/settings";
import { presetsOf } from "@/engine/animation";
import { EASINGS } from "@/engine/easing";
import { clamp } from "@/engine/geometry";
import { ANIMATED_PROPERTIES, ANIMATION_KINDS, ANIMATION_TRIGGERS, type AnimatedProperty, type Animation, type AnimationPreset, type Easing, type Slide, type Track } from "@/engine/model";
import type { MessageKey } from "@/i18n/messages";
import { useDocument, useEditor, useSettings, useSlide, useT } from "../hooks";
import { Button, IconButton } from "../primitives/Button";
import { cn } from "../primitives/cn";
import { NumberInput, Row, Segmented, SliderRow } from "../primitives/Fields";
import { menuContent, menuItem } from "../primitives/menu";
import { EasingEditor } from "./EasingEditor";
import { Advanced, Section } from "./Section";

const KIND_LABELS: Record<Animation["kind"], MessageKey> = { in: "kindIn", emphasis: "kindEmphasis", out: "kindOut" };
const DIRECTIONS = [["left", ArrowLeft, "dirLeft"], ["right", ArrowRight, "dirRight"], ["up", ArrowUp, "dirUp"], ["down", ArrowDown, "dirDown"]] as const;
const DIRECTED: ReadonlySet<AnimationPreset> = new Set(["move", "fly", "wipe", "spin", "float", "turn", "travel"]);
const WITHOUT_AMOUNT: ReadonlySet<AnimationPreset> = new Set(["appear", "fade", "fly", "wipe", "keyframes"]);

export function MotionPanel() {
  const t = useT();
  const doc = useDocument();
  const slide = useSlide();
  const animationId = useEditor((s) => s.animationId);
  const count = useEditor((s) => s.selection.length);
  if (!slide) return null;
  if (doc?.masters.includes(slide.id)) return <p className="px-4 py-2 leading-relaxed text-ink-soft">{t("masterMotion")}</p>;
  const animation = slide.animations.find((a) => a.id === animationId);
  return (
    <>
      {slide.animations.length > 0 && <div data-motion className="border-b border-line"><Order slide={slide} animationId={animationId} /></div>}
      {animation ? <Settings key={animation.id} animation={animation} /> : <Add count={count} />}
    </>
  );
}

function PresetGrid({ kind, value, onPick }: { kind: Animation["kind"]; value: AnimationPreset | null; onPick: (preset: AnimationPreset) => void }) {
  const t = useT();
  return (
    <div role="group" aria-label={t("motionPreset")} className="grid grid-cols-2 gap-1.5">
      {presetsOf(kind).map((preset) => (
        <button key={preset} type="button" aria-pressed={preset === value} onClick={() => onPick(preset)}
          className="h-9 rounded-[10px] bg-field px-2 transition-colors hover:bg-hover aria-pressed:font-medium aria-pressed:ring-2 aria-pressed:ring-selection">
          {t(`preset.${preset}`)}
        </button>
      ))}
    </div>
  );
}

function KindSwitch({ value, onChange }: { value: Animation["kind"]; onChange: (kind: Animation["kind"]) => void }) {
  const t = useT();
  return <Segmented label={t("motionPreset")} value={value} onChange={onChange} options={ANIMATION_KINDS.map((k) => ({ value: k, label: t(KIND_LABELS[k]) }))} />;
}

function Add({ count }: { count: number }) {
  const t = useT();
  const [kind, setKind] = useState<Animation["kind"]>("in");
  return (
    <Section title={t("motionAdd")}>
      {count === 0 ? <p className="leading-relaxed text-ink-soft">{t("motionHint")}</p> : (
        <>
          <KindSwitch value={kind} onChange={setKind} />
          <PresetGrid kind={kind} value={null} onPick={(preset) => addAnimation(kind, preset)} />
        </>
      )}
    </Section>
  );
}

function Settings({ animation: a }: { animation: Animation }) {
  const t = useT();
  const [kind, setKind] = useState(a.kind);
  const change = (patch: Partial<Animation>, mergeKey: string | null = null) => updateAnimation(a.id, patch, mergeKey);
  const seconds = (key: "duration" | "delay") => (
    <SliderRow label={t(key)} suffix={t("seconds")} min={0} max={5} step={0.1} value={a[key] / 1000}
      onChange={(v) => change({ [key]: Math.round(clamp(v, 0, 600) * 1000) }, key)} />
  );
  return (
    <>
      <Section title={t("motion")}>
        {a.preset === "keyframes" ? <p className="flex items-center gap-1.5 text-ink-soft"><Diamond aria-hidden className="size-3.5 text-selection" />{t("preset.keyframes")}</p> : (
          <>
            <KindSwitch value={kind} onChange={setKind} />
            <PresetGrid kind={kind} value={kind === a.kind ? a.preset : null} onPick={(preset) => setPreset(a, kind, preset)} />
          </>
        )}
        <div className="grid gap-1.5">
          <span className="text-ink-soft">{t("trigger")}</span>
          <Segmented label={t("trigger")} value={a.trigger} onChange={(trigger) => change({ trigger })} options={ANIMATION_TRIGGERS.map((x) => ({ value: x, label: t(`trigger.${x}`) }))} />
        </div>
        {a.preset !== "appear" && seconds("duration")}
        {seconds("delay")}
        {DIRECTED.has(a.preset) && (
          <Row label={t("direction")}>
            <Segmented label={t("direction")} value={a.direction} onChange={(direction) => change({ direction })}
              options={DIRECTIONS.map(([value, Icon, label]) => ({ value, label: <Icon aria-hidden />, title: t(label) }))} />
          </Row>
        )}
        {!WITHOUT_AMOUNT.has(a.preset) && <SliderRow label={t("amount")} suffix="%" max={300} step={5} value={a.amount * 100} onChange={(v) => change({ amount: clamp(v, 0, 1000) / 100 }, "amount")} />}
        {a.kind === "emphasis" && (
          <>
            <label className="flex h-8 items-center justify-between">
              {t("repeatEndless")}
              <Switch.Root checked={a.repeat === 0} onCheckedChange={(on) => change({ repeat: on ? 0 : 1 })} className="h-6 w-10 rounded-full bg-active p-0.5 transition-colors data-[state=checked]:bg-selection">
                <Switch.Thumb className="block size-5 rounded-full bg-white shadow transition-transform data-[state=checked]:translate-x-4" />
              </Switch.Root>
            </label>
            {a.repeat > 0 && <Row label={t("repeat")}><NumberInput label={t("repeat")} value={a.repeat} min={1} max={1000} onChange={(v) => change({ repeat: Math.round(v) }, "repeat")} /></Row>}
          </>
        )}
      </Section>
      {a.preset !== "appear" && <Section title={t("easing")}><AnimationEasing value={a.easing} onChange={(easing, key) => change({ easing }, key)} /></Section>}
      {a.preset === "keyframes" && <Keyframes animation={a} />}
      <Section title={t("actions")} hideTitle>
        <Button variant="soft" onClick={() => playAnimation(a.id)}><Play aria-hidden />{t("preview")}</Button>
        {a.preset !== "keyframes" && a.preset !== "appear" && <Button variant="soft" onClick={() => expandToKeyframes(a.id)}><Diamond aria-hidden />{t("keyframesEdit")}</Button>}
        <Button variant="danger" onClick={() => removeAnimation(a.id)}><Trash2 aria-hidden />{t("motionRemove")}</Button>
      </Section>
    </>
  );
}

const EASING_TYPES: Record<Easing["type"], { label: MessageKey; initial: Easing }> = {
  bezier: { label: "curve", initial: { type: "bezier", points: [...EASINGS.smooth] } },
  spring: { label: "spring", initial: { type: "spring", bounce: 0.4 } },
  bounce: { label: "bounceEase", initial: { type: "bounce" } },
  steps: { label: "stepsEase", initial: { type: "steps", count: 4 } },
};

function AnimationEasing({ value, onChange }: { value: Easing; onChange: (easing: Easing, mergeKey: string | null) => void }) {
  const t = useT();
  return (
    <>
      <Segmented label={t("easing")} value={value.type} onChange={(type) => onChange(EASING_TYPES[type].initial, null)}
        options={(Object.keys(EASING_TYPES) as Easing["type"][]).map((type) => ({ value: type, label: t(EASING_TYPES[type].label) }))} />
      {value.type === "bezier" && <EasingEditor value={value.points} onChange={(points, key) => onChange({ type: "bezier", points }, key)} />}
      {value.type === "spring" && <SliderRow label={t("springBounce")} suffix="%" value={value.bounce * 100} onChange={(v) => onChange({ type: "spring", bounce: clamp(v, 0, 100) / 100 }, "bounce")} />}
      {value.type === "steps" && <SliderRow label={t("stepsCount")} min={1} max={20} value={value.count} onChange={(v) => onChange({ type: "steps", count: Math.round(clamp(v, 1, 100)) }, "steps")} />}
    </>
  );
}

/** Shown in percent. Everything else is pixels or degrees. */
const PERCENT: ReadonlySet<AnimatedProperty> = new Set(["scale", "opacity", "insetLeft", "insetRight", "insetTop", "insetBottom"]);
const neutral = (p: AnimatedProperty) => (p === "scale" || p === "opacity" ? 1 : 0);

function Keyframes({ animation: a }: { animation: Animation }) {
  const t = useT();
  const setTracks = (tracks: Track[], mergeKey: string | null = null) => updateAnimation(a.id, { tracks }, mergeKey);
  const setTrack = (track: Track, mergeKey: string | null = null) =>
    setTracks(a.tracks.map((x) => (x.property === track.property ? { ...track, keys: track.keys.toSorted((p, q) => p.at - q.at) } : x)), mergeKey);
  const free = ANIMATED_PROPERTIES.filter((p) => !a.tracks.some((x) => x.property === p));
  return (
    <Section title={t("keyframes")}>
      <Advanced>
        <p className="text-xs text-ink-soft">{t("keyframesHint")}</p>
        {a.tracks.map((track) => {
          const { property, keys } = track;
          const unit = PERCENT.has(property) ? 100 : 1;
          const name = t(`prop.${property}`);
          const edit = (index: number, patch: Partial<Track["keys"][number]>, key: string) => setTrack({ ...track, keys: keys.map((k, i) => (i === index ? { ...k, ...patch } : k)) }, key);
          return (
            <div key={property} role="group" aria-label={name} className="grid gap-1.5">
              <div className="flex items-center justify-between">
                <span className="font-medium">{name}</span>
                <span className="flex">
                  <IconButton size="small" icon={Plus} label={`${t("keyAdd")}: ${name}`} disabled={keys.length >= 200} onClick={() => {
                    // In the middle of the widest gap, so that it never hides another one.
                    const last = keys.at(-1) ?? { at: 0, value: neutral(property) };
                    const gaps = keys.slice(1).map((k, i) => ({ from: keys[i] ?? k, to: k })).sort((p, q) => q.to.at - q.from.at - (p.to.at - p.from.at));
                    const gap = gaps[0];
                    setTrack({ ...track, keys: [...keys, gap ? { at: (gap.from.at + gap.to.at) / 2, value: (gap.from.value + gap.to.value) / 2 } : { at: last.at < 1 ? 1 : 0, value: last.value }] });
                  }} />
                  <IconButton size="small" icon={Trash2} label={`${t("trackRemove")}: ${name}`} onClick={() => setTracks(a.tracks.filter((x) => x !== track))} />
                </span>
              </div>
              {keys.map((k, i) => (
                <div key={i} className="flex items-center gap-1.5">
                  <NumberInput label={`${name} ${i + 1}: ${t("keyAt")}`} suffix="%" min={0} max={100} value={k.at * 100} onChange={(v) => edit(i, { at: v / 100 }, `key-at-${property}-${i}`)} />
                  <NumberInput label={`${name} ${i + 1}: ${t("keyValue")}`} {...(unit === 100 && { suffix: "%" })} value={k.value * unit} onChange={(v) => edit(i, { value: v / unit }, `key-${property}-${i}`)} />
                  <IconButton size="small" icon={X} label={`${t("keyRemove")}: ${name} ${i + 1}`} disabled={keys.length === 1} onClick={() => setTrack({ ...track, keys: keys.toSpliced(i, 1) })} />
                </div>
              ))}
            </div>
          );
        })}
        {free.length > 0 && (
          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild><Button variant="soft"><Plus aria-hidden />{t("trackAdd")}</Button></DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content align="end" sideOffset={6} className={menuContent}>
                {free.map((property) => (
                  <DropdownMenu.Item key={property} className={menuItem} onSelect={() => setTracks([...a.tracks, { property, keys: [{ at: 0, value: neutral(property) }, { at: 1, value: neutral(property) }] }])}>{t(`prop.${property}`)}</DropdownMenu.Item>
                ))}
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        )}
      </Advanced>
    </Section>
  );
}

const reveal = (row: HTMLElement | null) => row?.scrollIntoView({ block: "nearest" });

function Order({ slide, animationId }: { slide: Slide; animationId: string | null }) {
  const t = useT();
  const playing = useStore(animationPreview, (s) => s.playing);
  const timelineOpen = useSettings((s) => s.timelineOpen);
  const names = useMemo(() => new Map(slide.nodes.map((n) => [n.id, n.type === "text" ? n.text.split("\n")[0] || n.name : n.name])), [slide.nodes]);
  const { animations } = slide;
  let click = 0;
  return (
    <Section title={t("motionList")}>
          <ol aria-label={t("motionList")} className="-mx-1.5 grid max-h-52 gap-0.5 overflow-y-auto">
            {animations.map((a, i) => {
              if (a.trigger === "click") click++;
              const active = a.id === animationId;
              return (
                <li key={a.id} ref={active ? reveal : null} className={cn("flex items-center rounded-control", active ? "bg-active" : "hover:bg-hover")}>
                  <button type="button" aria-pressed={active} onClick={() => selectAnimation(active ? null : a)} className="flex h-9 min-w-0 flex-1 items-center gap-2 px-2 text-left">
                    <span className={cn("grid size-5 shrink-0 place-items-center rounded-md text-xs tabular-nums", a.trigger === "click" ? "bg-selection text-white" : "text-ink-soft")}>
                      {a.trigger === "click" ? click : a.trigger === "with" ? "+" : "›"}
                    </span>
                    <span className="truncate">{names.get(a.nodeId)}</span>
                    <span className="ml-auto flex shrink-0 items-center gap-1 text-xs text-ink-soft">{a.kind === "emphasis" && a.repeat === 0 && <Repeat aria-hidden className="size-3" />}{t(`preset.${a.preset}`)}</span>
                  </button>
                  {active && (
                    <span className="flex pr-1">
                      <IconButton size="small" icon={ChevronUp} label={t("motionEarlier")} disabled={i === 0} onClick={() => moveAnimation(a.id, -1)} />
                      <IconButton size="small" icon={ChevronDown} label={t("motionLater")} disabled={i === animations.length - 1} onClick={() => moveAnimation(a.id, 1)} />
                    </span>
                  )}
                </li>
              );
            })}
          </ol>
          <Button variant="soft" onClick={() => (playing ? stopAnimationPreview() : playAnimations())}>{playing ? <Square aria-hidden /> : <Play aria-hidden />}{t(playing ? "motionStop" : "motionPlay")}</Button>
      <Button variant="soft" aria-pressed={timelineOpen} onClick={() => updateSettings({ timelineOpen: !timelineOpen, notesOpen: false })}><ChartNoAxesGantt aria-hidden />{t("motionTimeline")}</Button>
    </Section>
  );
}
