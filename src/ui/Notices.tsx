import { X } from "lucide-react";
import { useEffect } from "react";
import { dismissNotice, type Notice } from "@/editor/editorStore";
import { useStore } from "zustand";
import { pluginStore } from "@/editor/plugins/plugins";
import { useEditor, useT } from "./hooks";
import { Button, IconButton } from "./primitives/Button";

function NoticeCard({ notice }: { notice: Notice }) {
  const t = useT();
  useEffect(() => {
    const timer = setTimeout(() => dismissNotice(notice.id), 9000);
    return () => clearTimeout(timer);
  }, [notice.id]);
  return (
    <div className="flex w-[380px] items-start gap-3 rounded-2xl border border-line bg-popover py-3 pr-2 pl-4 shadow-float">
      <div className="flex-1 pt-1">
        <p className="font-semibold">{t(notice.title)}</p>
        <p className="mt-0.5 text-ink-soft">{t(notice.detail, notice.values)}</p>
      </div>
      <IconButton icon={X} size="small" label={t("close")} onClick={() => dismissNotice(notice.id)} />
    </div>
  );
}

export const Notices = () => {
  const t = useT();
  const notices = useEditor((s) => s.notices);
  const importing = useEditor((s) => s.importing);
  const running = useStore(pluginStore, (s) => s.running);
  return (
    <div className="pointer-events-none fixed bottom-16 left-1/2 z-50 grid -translate-x-1/2 gap-2 *:pointer-events-auto">
      {importing && (
        <div role="status" className="w-[380px] rounded-2xl border border-line bg-popover px-4 py-3 shadow-float">
          <p className="truncate font-semibold">{t("importing", { name: importing.name })}</p>
          <progress key={String(importing.part === null)} {...(importing.part !== null && { value: importing.part })} max={1} aria-label={t("importing", { name: importing.name })} className="mt-2 h-1.5 w-full accent-selection" />
        </div>
      )}
      {running && (
        <div role="status" className="flex w-[380px] items-center justify-between gap-3 rounded-2xl border border-line bg-popover py-2 pr-2 pl-4 shadow-float">
          <p className="truncate font-semibold">{t("pluginRunning", { name: running.name })}</p>
          <Button variant="soft" onClick={running.stop}>{t("pluginStop")}</Button>
        </div>
      )}
      <div role="alert" className="grid gap-2">{notices.map((n) => <NoticeCard key={n.id} notice={n} />)}</div>
    </div>
  );
};
