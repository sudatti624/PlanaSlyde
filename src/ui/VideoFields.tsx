import { VIDEO_FORMATS, videoSize, type VideoOptions } from "@/editor/video";
import type { PlanaDocument } from "@/engine/model";
import { useT } from "./hooks";
import { NumberInput, Row, Segmented } from "./primitives/Fields";
import { Toggle } from "./primitives/Toggle";

const SIZES = { mp4: [1280, 1920, 3840], webm: [1280, 1920, 3840], gif: [480, 800, 1280] } as const;
const RATES = { mp4: [30, 60], webm: [30, 60], gif: [10, 20] } as const;

interface Props { doc: PlanaDocument; options: VideoOptions; seconds: number; onChange: (change: Partial<VideoOptions>) => void }

export function VideoFields({ doc, options, seconds, onChange }: Props) {
  const t = useT();
  const { format } = options;
  const choose = (next: VideoOptions["format"]) =>
    // GIF files become huge with the sizes of videos.
    onChange({ format: next, ...((next === "gif") === (format === "gif") ? {} : { size: SIZES[next][1], fps: RATES[next][0] }) });
  const time = `${Math.floor(Math.round(seconds) / 60)}:${String(Math.round(seconds) % 60).padStart(2, "0")}`;
  return (
    <>
      <Row label={t("videoFormat")}>
        <Segmented label={t("videoFormat")} value={format} onChange={choose} options={VIDEO_FORMATS.map((value) => ({ value, label: { mp4: "MP4", webm: "WebM", gif: "GIF" }[value] }))} />
      </Row>
      <Row label={t("videoSize")}>
        <Segmented label={t("videoSize")} value={String(options.size)} onChange={(size) => onChange({ size: Number(size) })}
          options={SIZES[format].map((size) => {
            const { width, height } = videoSize(doc.slideSize, size);
            return { value: String(size), label: `${width} × ${height}` };
          })} />
      </Row>
      <Row label={t("videoRate")}>
        <Segmented label={t("videoRate")} value={String(options.fps)} onChange={(fps) => onChange({ fps: Number(fps) })} options={RATES[format].map((fps) => ({ value: String(fps), label: `${fps} fps` }))} />
      </Row>
      {format !== "gif" && (
        <Row label={t("videoQuality")}>
          <Segmented label={t("videoQuality")} value={options.quality} onChange={(quality) => onChange({ quality })} options={[{ value: "standard", label: t("exportStandard") }, { value: "high", label: t("exportHigh") }]} />
        </Row>
      )}
      <Row label={t("videoPause")} htmlFor="video-pause">
        <NumberInput id="video-pause" label={t("videoPause")} value={options.pause} onChange={(pause) => onChange({ pause })} min={0} max={600} step={0.5} suffix={t("secondsShort")} className="max-w-24" />
        <span className="ml-auto text-ink-soft tabular-nums">{t("videoLength", { time })}</span>
      </Row>
      {format === "webm" && <Toggle label={t("videoTransparent")} hint={t("videoTransparentHint")} checked={options.transparent} onChange={(transparent) => onChange({ transparent })} />}
    </>
  );
}
