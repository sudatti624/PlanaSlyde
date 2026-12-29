import { createElement, useDeferredValue, useEffect, useState } from "react";
import { findIcons, insertIcon, loadIcons, type Icon } from "@/editor/icons";
import { editorStore } from "@/editor/editorStore";
import { useEditor, useT } from "../hooks";
import { Button } from "../primitives/Button";
import { Modal } from "../primitives/Modal";

const PAGE = 180;
const close = () => editorStore.setState({ iconsOpen: false });

export function IconDialog() {
  const t = useT();
  const open = useEditor((s) => s.iconsOpen);
  return <Modal open={open} onOpenChange={(o) => !o && close()} title={t("icons")} wide>{open && <IconPicker />}</Modal>;
}

/** Drawn from the data, because a component for each of them would be loaded at the start. */
export const IconPicture = ({ icon }: { icon: Icon }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden className="size-6">
    {icon.elements.map(([tag, attrs], i) => createElement(tag, { key: i, ...attrs }))}
  </svg>
);

function IconPicker() {
  const t = useT();
  const [all, setAll] = useState<ReadonlyMap<string, Icon> | null>(null);
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const wanted = useDeferredValue(query);
  useEffect(() => void loadIcons().then(setAll), []);
  const found = all ? findIcons(all, wanted) : [];
  return (
    <div className="grid gap-3">
      <input
        type="search" autoFocus aria-label={t("iconSearch")} placeholder={t("iconSearchHint")} value={query}
        onChange={(e) => { setQuery(e.target.value); setLimit(PAGE); }}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing && wanted.trim() && found[0]) insertIcon(found[0]); }}
        className="h-10 w-full rounded-control bg-field px-3.5 outline-none select-text focus:ring-2 focus:ring-selection"
      />
      <div className="h-[400px] overflow-y-auto">
        <div role="group" aria-label={t("icons")} className="grid grid-cols-10 gap-1">
          {found.slice(0, limit).map((icon) => (
            <button key={icon.name} type="button" title={icon.name} aria-label={icon.name} onClick={() => insertIcon(icon)}
              className="grid aspect-square place-items-center rounded-control outline-none transition-colors hover:bg-hover focus-visible:ring-2 focus-visible:ring-selection focus-visible:ring-inset">
              <IconPicture icon={icon} />
            </button>
          ))}
        </div>
        {all && found.length === 0 && <p className="py-16 text-center text-ink-soft">{t("iconNone")}</p>}
        {found.length > limit && <Button variant="soft" className="mx-auto my-3 flex" onClick={() => setLimit(limit + PAGE)}>{t("showMore")}</Button>}
      </div>
    </div>
  );
}
