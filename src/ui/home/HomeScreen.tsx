import { FolderOpen, Settings, X } from "lucide-react";
import { useCallback, useEffect, useState, type DragEvent } from "react";
import { newProject, openDropped, openPath, openWithDialog } from "@/editor/project";
import { TEMPLATE_BACKGROUNDS, type TemplateId } from "@/editor/templates";
import { SLIDE_SIZES, type SlideSizePreset } from "@/engine/factory";
import { LIMITS } from "@/engine/model";
import type { MessageKey } from "@/i18n/messages";
import { platform, type RecentProject } from "@/platform";
import { useSettings, useT } from "../hooks";
import { Logo } from "../Logo";
import { paintCss } from "../paintCss";
import { Button, IconButton } from "../primitives/Button";
import { NumberInput, Segmented } from "../primitives/Fields";

const TEMPLATES: { id: TemplateId; label: MessageKey }[] = [
  { id: "blank", label: "templateBlank" },
  { id: "pastel", label: "templatePastel" },
  { id: "mono", label: "templateMono" },
];
type SizeChoice = SlideSizePreset | "custom";

function TemplatePreview({ id, ratio }: { id: TemplateId; ratio: number }) {
  const ink = id === "mono" ? "bg-white" : "bg-[#202020]";
  return (
    <span className="grid h-[168px] place-items-center">
      <span
        className="relative block overflow-hidden rounded-xl shadow-float transition-transform duration-300 group-hover:-translate-y-1.5"
        style={{ aspectRatio: ratio, background: paintCss(TEMPLATE_BACKGROUNDS[id]), width: `min(100%, ${168 * ratio}px)` }}
      >
        {id === "pastel" && <span className="absolute -top-[18%] -right-[8%] aspect-square w-[42%] rounded-full bg-white/50" />}
        {id === "mono" && <span className="absolute top-[40%] left-[10%] h-[3%] w-[9%] rounded-full bg-[#FFDE45]" />}
        {id !== "blank" && (
          <>
            <span className={`absolute top-[52%] left-[10%] h-[9%] w-[46%] rounded-full ${ink}`} />
            <span className={`absolute top-[68%] left-[10%] h-[3.5%] w-[28%] rounded-full opacity-50 ${ink}`} />
          </>
        )}
      </span>
    </span>
  );
}

function RecentCard({ project, onRemoved }: { project: RecentProject; onRemoved: () => void }) {
  const t = useT();
  const language = useSettings((s) => s.language);
  const [thumbnail, setThumbnail] = useState<string | null>(null);
  useEffect(() => {
    let url: string | null = null;
    let active = true;
    platform.recentThumbnail(project.path).then(
      (bytes) => {
        if (!active) return;
        url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "image/png" }));
        setThumbnail(url);
      },
      () => undefined, // Moved or without a preview: the card stays usable.
    );
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [project.path, project.openedAt]);
  return (
    <li className="group relative">
      <button type="button" title={project.path} onClick={() => void openPath(project.path)} className="block w-full rounded-2xl p-2 text-left transition-colors hover:bg-hover">
        <span className="grid aspect-video place-items-center overflow-hidden rounded-xl bg-field">
          {thumbnail ? <img src={thumbnail} alt="" className="size-full object-contain" /> : <Logo className="w-10 opacity-40" />}
        </span>
        <span className="mt-2 block truncate px-1 font-medium">{project.title}</span>
        <span className="block px-1 text-xs text-ink-soft">
          {new Date(project.openedAt).toLocaleString(language, { dateStyle: "medium", timeStyle: "short" })}
        </span>
      </button>
      <IconButton
        icon={X}
        size="small"
        label={t("removeFromRecent")}
        className="absolute top-3.5 right-3.5 bg-popover opacity-0 shadow-sm group-hover:opacity-100 focus-visible:opacity-100"
        onClick={() => void platform.removeRecent(project.path).then(onRemoved)}
      />
    </li>
  );
}

export function HomeScreen({ onOpenSettings }: { onOpenSettings: () => void }) {
  const t = useT();
  const [recent, setRecent] = useState<RecentProject[]>([]);
  const [choice, setChoice] = useState<SizeChoice>("16:9");
  const [custom, setCustom] = useState({ width: 1920, height: 1080 });
  const refresh = useCallback(() => void platform.listRecent().then(setRecent, () => undefined), []);
  useEffect(refresh, [refresh]);

  const size = choice === "custom" ? custom : SLIDE_SIZES[choice];
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    const file = [...e.dataTransfer.files].find((f) => f.name.toLowerCase().endsWith(".plana"));
    if (file) void openDropped(file);
  };
  const { min, max } = LIMITS.slideSize;

  return (
    <main className="h-full overflow-y-auto" onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
      <div className="mx-auto flex min-h-full max-w-[1080px] flex-col px-10 pt-8 pb-12">
        <header className="flex items-center gap-3">
          <Logo className="w-9" />
          <span className="text-base font-semibold tracking-tight">PlanaSlyde</span>
          <div className="ml-auto flex gap-1.5">
            {platform.hasFiles && (
              <Button variant="ghost" onClick={() => void openWithDialog()}>
                <FolderOpen aria-hidden />
                {t("openFile")}
              </Button>
            )}
            <IconButton icon={Settings} label={t("settings")} onClick={onOpenSettings} />
          </div>
        </header>

        <h1 className="mt-14 text-[40px] leading-tight font-semibold tracking-[-0.03em] text-balance">{t("tagline")}</h1>

        <section className="mt-9 rounded-stage border border-line bg-panel p-7" aria-label={t("newProject")}>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
            <h2 className="mr-auto text-[15px] font-semibold">{t("startWith")}</h2>
            <span className="text-ink-soft">{t("slideSize")}</span>
            <div className="w-[380px]">
              <Segmented<SizeChoice>
                label={t("slideSize")}
                value={choice}
                onChange={setChoice}
                options={[
                  ...(["16:9", "16:10", "4:3"] as const).map((value) => ({ value, label: value })),
                  { value: "9:16", label: t("portrait") },
                  { value: "custom", label: t("custom") },
                ]}
              />
            </div>
            {choice === "custom" && (
              <div className="flex w-44 items-center gap-1.5">
                <NumberInput label={t("width")} value={custom.width} min={min} max={max} onChange={(width) => setCustom({ ...custom, width })} />
                ×
                <NumberInput label={t("height")} value={custom.height} min={min} max={max} onChange={(height) => setCustom({ ...custom, height })} />
              </div>
            )}
          </div>
          <div className="mt-6 grid grid-cols-3 gap-7">
            {TEMPLATES.map(({ id, label }) => (
              <button key={id} type="button" className="group rounded-2xl text-left" onClick={() => void newProject(size, id)}>
                <TemplatePreview id={id} ratio={size.width / size.height} />
                <span className="mt-3 block font-medium">{t(label)}</span>
              </button>
            ))}
          </div>
        </section>

        {platform.hasFiles ? (
          <section className="mt-9" aria-label={t("recent")}>
            <h2 className="px-2 text-[15px] font-semibold">{t("recent")}</h2>
            {recent.length === 0 ? (
              <p className="mt-2 px-2 text-ink-soft">{t("recentEmpty")}<br />{t("dropHint")}</p>
            ) : (
              <ul className="mt-3 grid grid-cols-4 gap-3">
                {recent.map((p) => <RecentCard key={p.path} project={p} onRemoved={refresh} />)}
              </ul>
            )}
          </section>
        ) : (
          <p className="mt-8 px-2 text-ink-soft">{t("browserNotice")}</p>
        )}
      </div>
    </main>
  );
}
