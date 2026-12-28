import { Check, ChevronDown, Search } from "lucide-react";
import { Popover } from "radix-ui";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { installedFonts } from "@/editor/fonts";
import { APP_FONT, usedFonts } from "@/engine/fonts";
import { cssFontFamily } from "@/renderer/text";
import { useDocument, useT } from "../hooks";
import { Button } from "../primitives/Button";
import { menuContent } from "../primitives/menu";

/** Their letters are pictures, which would make their own names unreadable. */
const PICTURES = /dings|symbol|icons|mdl2|marlett|emoji|extra$/i;
const plain = (text: string) => text.normalize("NFKC").toLowerCase().replaceAll(" ", "");
const lookOf = (name: string) => ({ fontFamily: cssFontFamily({ fontFamily: PICTURES.test(name) ? APP_FONT : name }) });

interface FontPickerProps { value: string; onChange: (name: string) => void }

export function FontPicker({ value, onChange }: FontPickerProps) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <Button className="w-36 justify-between gap-1 px-2.5 font-normal max-[1240px]:w-24" aria-label={`${t("font")}: ${value === APP_FONT ? t("fontAppShort") : value}`} title={value === APP_FONT ? t("fontApp") : value}>
          <span className="truncate" style={lookOf(value)}>{value === APP_FONT ? t("fontAppShort") : value}</span>
          <ChevronDown className="!size-3.5 shrink-0 text-ink-soft" aria-hidden />
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="start" sideOffset={6} className={`${menuContent} flex w-80 flex-col`} onCloseAutoFocus={(e) => e.preventDefault()}>
          <FontList value={value} onPick={(name) => { onChange(name); setOpen(false); }} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function FontList({ value, onPick }: { value: string; onPick: (name: string) => void }) {
  const t = useT();
  const id = useId();
  const doc = useDocument();
  const list = useRef<HTMLDivElement>(null);
  const [installed, setInstalled] = useState<string[] | null>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  useEffect(() => {
    let current = true;
    void installedFonts().then((fonts) => current && setInstalled(fonts));
    return () => { current = false; };
  }, []);

  const groups = useMemo(() => {
    const matches = (name: string) => plain(name).includes(plain(query));
    const app = matches(t("fontApp")) || matches("Inter Noto Sans JP") ? [APP_FONT] : [];
    return [
      { title: null, names: app },
      { title: t("fontsUsed"), names: doc ? usedFonts(doc).filter(matches) : [] },
      { title: t("fontsInstalled"), names: (installed ?? []).filter(matches) },
    ].filter((g) => g.names.length > 0);
  }, [doc, installed, query, t]);
  const names = groups.flatMap((g) => g.names);
  const known = useMemo(() => new Set(installed?.map((n) => n.toLowerCase())), [installed]);
  const move = (to: number) => {
    const next = Math.max(0, Math.min(names.length - 1, to));
    setActive(next);
    list.current?.querySelector(`[data-index="${next}"]`)?.scrollIntoView({ block: "nearest" });
  };

  let index = 0;
  return (
    <>
      <div className="relative shrink-0">
        <Search aria-hidden className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-ink-soft" />
        <input
          role="combobox"
          aria-label={t("fontSearch")}
          aria-expanded
          aria-controls={id}
          aria-activedescendant={names[active] === undefined ? undefined : `${id}-${active}`}
          placeholder={t("fontSearch")}
          value={query}
          className="h-9 w-full rounded-control bg-field pr-2.5 pl-8.5 outline-none select-text focus:ring-2 focus:ring-selection"
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
            list.current?.scrollTo({ top: 0 });
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[e.key];
            if (step) {
              e.preventDefault();
              move(active + step);
            }
            const name = names[active];
            if (e.key === "Enter" && name !== undefined) onPick(name);
          }}
        />
      </div>
      <div ref={list} id={id} role="listbox" aria-label={t("font")} className="mt-1.5 max-h-[min(420px,60vh)] overflow-y-auto">
        {names.length === 0 && installed && <p className="px-2.5 py-3 text-ink-soft">{t("fontNone")}</p>}
        {groups.map((group) => (
          <div key={group.title ?? ""} role="group" aria-label={group.title ?? t("fontAppShort")}>
            {group.title && <p aria-hidden className="px-2.5 pt-2.5 pb-1 text-xs text-ink-soft">{group.title}</p>}
            {group.names.map((name) => {
              const i = index++;
              const app = name === APP_FONT;
              return (
                // Hundreds of fonts are slow to load. Rows out of sight are not drawn.
                <div key={name} id={`${id}-${i}`} data-index={i} role="option" aria-selected={name === value} title={name === APP_FONT ? undefined : name}
                  onPointerMove={() => i !== active && setActive(i)} onClick={() => onPick(name)}
                  className={`flex h-9 cursor-pointer items-center gap-2 rounded-control px-2.5 [contain-intrinsic-size:auto_36px] [content-visibility:auto] ${i === active ? "bg-hover" : ""}`}>
                  <span className={`truncate ${app ? "" : "text-[15px]"}`} style={lookOf(name)}>{app ? t("fontApp") : name}</span>
                  {!app && installed && installed.length > 0 && !known.has(name.toLowerCase()) && <span className="ml-auto shrink-0 text-xs text-danger">{t("fontNotInstalled")}</span>}
                  {name === value && <Check aria-hidden className="ml-auto size-4 shrink-0 text-accent-ink" />}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </>
  );
}
