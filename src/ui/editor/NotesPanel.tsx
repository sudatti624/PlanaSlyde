import { X } from "lucide-react";
import { updateNotes } from "@/editor/actions";
import { sealHistory } from "@/editor/documentStore";
import { updateSettings } from "@/editor/settings";
import { LIMITS } from "@/engine/model";
import { useSlide, useT } from "../hooks";
import { IconButton } from "../primitives/Button";

export const NOTES_HEIGHT = 156;

export function NotesPanel() {
  const t = useT();
  const slide = useSlide();
  if (!slide) return null;
  return (
    <section aria-label={t("notes")} className="glass flex h-full flex-col rounded-panel">
      <div className="flex items-center justify-between pt-1.5 pr-1.5 pl-4">
        <h2 className="font-semibold">{t("notes")}</h2>
        <IconButton size="small" icon={X} label={t("close")} onClick={() => updateSettings({ notesOpen: false })} />
      </div>
      <textarea
        key={slide.id}
        aria-label={t("notes")}
        placeholder={t("notesHint")}
        value={slide.notes}
        maxLength={LIMITS.notesLength}
        className="min-h-0 flex-1 resize-none rounded-b-panel bg-transparent px-4 pb-3 leading-relaxed outline-none select-text placeholder:text-ink-soft"
        onChange={(e) => updateNotes(slide.id, e.target.value)}
        onBlur={sealHistory}
        onKeyDown={(e) => e.key === "Escape" && !e.nativeEvent.isComposing && e.currentTarget.blur()}
      />
    </section>
  );
}
