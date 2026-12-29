import { Search } from "lucide-react";
import { Dialog } from "radix-ui";
import { useMemo, useState } from "react";
import { useStore } from "zustand";
import { COMMANDS, isPossible, keyOf } from "@/editor/commands";
import { editorStore, setView, showSlide } from "@/editor/editorStore";
import { pluginStore, runPlugin } from "@/editor/plugins/plugins";
import { MESSAGES, translate } from "@/i18n/messages";
import { useDocument, useEditor, useSettings, useT } from "./hooks";
import { cn } from "./primitives/cn";

const close = () => editorStore.setState({ paletteOpen: false });
/** Width and case do not matter, as people switch between input methods. */
const plain = (text: string) => text.normalize("NFKC").toLowerCase();

interface Entry { id: string; label: string; detail: string; words: string; key: string | null; run: () => void }

export function CommandPalette() {
  const open = useEditor((s) => s.paletteOpen);
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && close()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-[#20123f]/15" />
        <Dialog.Content aria-describedby={undefined} className="fixed top-[14vh] left-1/2 z-40 w-[560px] max-w-[calc(100vw-32px)] -translate-x-1/2 overflow-hidden rounded-[20px] border border-line bg-popover shadow-float backdrop-blur-xl outline-none">
          <Palette />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Palette() {
  const t = useT();
  const doc = useDocument();
  const own = useSettings((s) => s.shortcuts);
  const plugins = useStore(pluginStore, (s) => s.plugins);
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const all = useMemo((): Entry[] => [
    // Either language finds them.
    ...COMMANDS.filter((c) => c.id !== "palette" && isPossible(c)).map((c): Entry => ({
      id: c.id, label: t(c.label), detail: t(`commands.${c.group}`), key: keyOf(c.id, own), run: c.run,
      words: plain(`${MESSAGES.ja[c.label]} ${MESSAGES.en[c.label]} ${translate("ja", `commands.${c.group}`)}`),
    })),
    ...(doc ? plugins.filter((p) => p.enabled) : []).flatMap((p) => p.manifest.commands.map((c): Entry => ({
      id: `plugin:${p.manifest.id}:${c.id}`, label: c.name, detail: p.manifest.name, key: null, words: plain(`${c.name} ${p.manifest.name}`), run: () => void runPlugin(p, c.id),
    }))),
    ...(doc?.slideOrder ?? []).map((id, i): Entry => {
      const name = doc?.slides[id]?.name ?? "";
      return { id: `slide:${id}`, label: name, detail: `${t("slide")} ${i + 1}`, key: null, words: plain(`${name} ${i + 1}`), run: () => { setView("slide"); showSlide(id); } };
    }),
  ], [doc, own, plugins, t]);
  const words = plain(query).split(/\s+/).filter(Boolean);
  const found = all.filter((e) => (words.length === 0 ? !e.id.startsWith("slide:") : words.every((w) => e.words.includes(w))));
  const index = Math.min(at, found.length - 1);

  const run = (entry: Entry | undefined) => {
    if (!entry) return;
    close();
    // The dialog has to be gone first, because it holds the focus.
    setTimeout(entry.run, 0);
  };
  const move = (to: number) => {
    const next = (to + found.length) % Math.max(1, found.length);
    setAt(next);
    document.getElementById(`command-${next}`)?.scrollIntoView({ block: "nearest" });
  };
  return (
    <>
      <Dialog.Title className="sr-only">{t("palette")}</Dialog.Title>
      <div className="flex items-center gap-3 border-b border-line px-4">
        <Search aria-hidden className="size-4 shrink-0 text-ink-soft" />
        <input
          autoFocus role="combobox" aria-expanded aria-controls="commands" aria-activedescendant={index >= 0 ? `command-${index}` : undefined}
          aria-label={t("palette")} placeholder={t("paletteHint")} value={query} spellCheck={false}
          className="h-13 min-w-0 flex-1 bg-transparent text-[15px] outline-none select-text"
          onChange={(e) => {
            setQuery(e.target.value);
            setAt(0);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "ArrowDown") move(index + 1);
            else if (e.key === "ArrowUp") move(index - 1);
            else if (e.key === "Enter") run(found[index]);
            else return;
            e.preventDefault();
          }}
        />
      </div>
      <ul id="commands" role="listbox" aria-label={t("palette")} className="max-h-[52vh] overflow-y-auto p-2">
        {found.map((e, i) => (
          <li key={e.id} id={`command-${i}`} role="option" aria-selected={i === index} onPointerMove={() => setAt(i)} onClick={() => run(e)}
            className={cn("flex h-10 cursor-default items-center gap-3 rounded-xl px-3", i === index && "bg-active")}>
            <span className="truncate">{e.label}</span>
            <span className="shrink-0 text-xs text-ink-soft">{e.detail}</span>
            {e.key && <kbd className="ml-auto shrink-0 font-sans text-xs text-ink-soft">{e.key}</kbd>}
          </li>
        ))}
        {found.length === 0 && <li className="px-3 py-6 text-center text-ink-soft">{t("paletteNone")}</li>}
      </ul>
    </>
  );
}
