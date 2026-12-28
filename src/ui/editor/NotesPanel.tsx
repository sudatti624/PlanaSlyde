import { updateNotes } from "@/editor/actions";
import { sealHistory } from "@/editor/documentStore";
import { LIMITS } from "@/engine/model";
import { useSlide, useT } from "../hooks";

export function NotesPanel() {
  const t = useT();
  const slide = useSlide();
  if (!slide) return null;
  return (
    <textarea
      key={slide.id}
      aria-label={t("notes")}
      placeholder={t("notesHint")}
      value={slide.notes}
      maxLength={LIMITS.notesLength}
      className="h-28 shrink-0 resize-none border-t border-line bg-transparent px-5 py-3 leading-relaxed outline-none select-text placeholder:text-ink-soft"
      onChange={(e) => updateNotes(slide.id, e.target.value)}
      onBlur={sealHistory}
      onKeyDown={(e) => e.key === "Escape" && !e.nativeEvent.isComposing && e.currentTarget.blur()}
    />
  );
}
