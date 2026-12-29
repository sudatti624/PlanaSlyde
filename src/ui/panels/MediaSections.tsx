import { useRef, useState } from "react";
import { changePlayback, setPoster, updateSelection } from "@/editor/actions";
import { mediaUrl } from "@/editor/assets";
import { isMediaAsset, trim } from "@/engine/media";
import type { AudioNode, MediaAsset, Playback, VideoNode } from "@/engine/model";
import type { MessageKey } from "@/i18n/messages";
import { useDocumentState, useT } from "../hooks";
import { Button } from "../primitives/Button";
import { ColorRow, NumberInput, Row, Segmented, SliderRow } from "../primitives/Fields";
import { Advanced, Section } from "./Section";

const seconds = (ms: number) => Math.round(ms / 10) / 100;

/** The file itself, with the controls of the browser. */
function Preview({ node, asset }: { node: VideoNode | AudioNode; asset: MediaAsset }) {
  const t = useT();
  const video = useRef<HTMLVideoElement>(null);
  const [busy, setBusy] = useState(false);
  const { volume } = node.playback;
  const level = (player: HTMLMediaElement | null) => {
    if (player) player.volume = volume;
  };
  const url = mediaUrl(asset);
  if (node.type === "audio") return <audio ref={level} src={url} controls controlsList="nodownload noplaybackrate" preload="metadata" aria-label={t("mediaPreview")} className="h-10 w-full" />;
  return (
    <>
      <video ref={(player) => { video.current = player; level(player); }} src={url} controls controlsList="nodownload noplaybackrate" crossOrigin="anonymous" preload="metadata" disablePictureInPicture aria-label={t("mediaPreview")} className="max-h-48 w-full rounded-control bg-black" />
      <Button variant="soft" disabled={busy} title={t("posterHint")} onClick={() => {
        if (!video.current) return;
        setBusy(true);
        void setPoster(node.id, video.current).finally(() => setBusy(false));
      }}>{t("posterSet")}</Button>
    </>
  );
}

export function MediaSections({ node }: { node: VideoNode | AudioNode }) {
  const t = useT();
  const asset = useDocumentState((s) => s.history?.present.assets[node.assetId]);
  if (!asset || !isMediaAsset(asset)) return null;
  const { playback } = node;
  const set = (change: Partial<Playback>, key?: string) => changePlayback((p) => ({ ...p, ...change }), key);
  const setAudio = (change: Partial<Pick<AudioNode, "across" | "hidden" | "color">>, key?: string) => updateSelection("hStyle", (n) => (n.type === "audio" ? { ...n, ...change } : n), key);
  const cut = (change: Partial<Pick<Playback, "from" | "to">>) => changePlayback((p) => trim(p, change, asset.duration));
  const toggle = (label: MessageKey, active: boolean, onClick: () => void) => (
    <Button variant="soft" className="px-2 data-[active=true]:bg-active data-[active=true]:text-accent-ink" aria-pressed={active} data-active={active} onClick={onClick}>{t(label)}</Button>
  );
  return (
    <Section title={t(node.type)}>
      <Preview key={asset.id} node={node} asset={asset} />
      <Row label={t("mediaStart")}>
        <Segmented label={t("mediaStart")} value={playback.start} onChange={(start) => set({ start })} options={[{ value: "auto", label: t("mediaAuto") }, { value: "click", label: t("mediaClick") }]} />
      </Row>
      <SliderRow label={t("volume")} value={Math.round(playback.volume * 100)} suffix="%" onChange={(v) => set({ volume: Math.min(1, v / 100) }, "volume")} />
      <div className="grid gap-1.5">
        {toggle("mediaLoop", playback.loop, () => set({ loop: !playback.loop }))}
        {node.type === "audio" && toggle("mediaAcross", node.across, () => setAudio({ across: !node.across }))}
        {node.type === "audio" && toggle("mediaHidden", node.hidden, () => setAudio({ hidden: !node.hidden }))}
      </div>
      {node.type === "audio" && <ColorRow label={t("color")} value={node.color} onChange={(color) => setAudio({ color }, "audio-color")} />}
      {asset.duration > 0 && (
        <Advanced>
          <p className="text-xs leading-relaxed text-ink-soft">{t("mediaPart", { seconds: seconds(asset.duration) })}</p>
          <div className="grid grid-cols-2 gap-1.5">
            <label className="grid gap-1 text-xs text-ink-soft">{t("mediaFrom")}
              <NumberInput label={t("mediaFrom")} value={seconds(playback.from)} min={0} max={seconds(asset.duration)} step={0.1} suffix="s" onChange={(v) => cut({ from: v * 1000 })} />
            </label>
            <label className="grid gap-1 text-xs text-ink-soft">{t("mediaTo")}
              <NumberInput label={t("mediaTo")} value={seconds(playback.to ?? asset.duration)} min={0} max={seconds(asset.duration)} step={0.1} suffix="s" onChange={(v) => cut({ to: v * 1000 })} />
            </label>
          </div>
        </Advanced>
      )}
    </Section>
  );
}
