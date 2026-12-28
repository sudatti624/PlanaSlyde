import { X } from "lucide-react";
import { useEffect } from "react";
import { dismissNotice, type Notice } from "@/editor/editorStore";
import { useEditor, useT } from "./hooks";
import { IconButton } from "./primitives/Button";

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
  const notices = useEditor((s) => s.notices);
  return (
    <div role="alert" className="pointer-events-none fixed bottom-16 left-1/2 z-50 grid -translate-x-1/2 gap-2 *:pointer-events-auto">
      {notices.map((n) => <NoticeCard key={n.id} notice={n} />)}
    </div>
  );
};
