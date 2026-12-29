import { ChevronDown, ChevronRight, Copy, PanelsTopLeft, Plus, SquareStack, Trash2 } from "lucide-react";
import { ContextMenu } from "radix-ui";
import { useState } from "react";
import { showSlide } from "@/editor/editorStore";
import { applyMasterEverywhere, createMaster, deleteMaster, duplicateMaster } from "@/editor/reuseActions";
import type { PlanaDocument } from "@/engine/model";
import { useEditor, useT } from "../hooks";
import { IconButton } from "../primitives/Button";
import { cn } from "../primitives/cn";
import { menuContent, menuItem, menuSeparator } from "../primitives/menu";
import { Thumbnail } from "./Thumbnail";

/** What several slides have in common, below the list of slides. */
export function Masters({ doc }: { doc: PlanaDocument }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const slideId = useEditor((s) => s.slideId);
  const inFlow = useEditor((s) => s.view === "flow");
  if (inFlow) return null;
  const shown = open || doc.masters.includes(slideId ?? "");
  const Icon = shown ? ChevronDown : ChevronRight;
  return (
    <section aria-label={t("masters")} className="flex max-h-1/2 shrink-0 flex-col border-t border-line">
      <div className="flex h-10 shrink-0 items-center pr-1.5 pl-1.5">
        <button type="button" aria-expanded={shown} onClick={() => setOpen(!shown)} className="flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-control px-1.5 text-left text-ink-soft transition-colors hover:text-ink">
          <Icon aria-hidden className="size-3.5" />{t("masters")}{doc.masters.length > 0 && <span className="tabular-nums">{doc.masters.length}</span>}
        </button>
        <IconButton size="small" icon={Plus} label={t("newMaster")} onClick={createMaster} />
      </div>
      {shown && (
        <ul className="grid gap-2 overflow-y-auto px-3 pb-3">
          {doc.masters.length === 0 && <li className="px-1 leading-relaxed text-ink-soft">{t("mastersEmpty")}</li>}
          {doc.masters.map((id) => {
            const master = doc.slides[id];
            const current = id === slideId;
            return master && (
              <li key={id}>
                <ContextMenu.Root>
                  <ContextMenu.Trigger asChild>
                    <button type="button" aria-label={master.name} aria-current={current} onClick={() => showSlide(id)}
                      className={cn("block w-full rounded-[13px] border-2 border-transparent p-0.5 text-left transition-[border-color,box-shadow] hover:border-active", current && "border-selection shadow-float hover:border-selection")}>
                      <Thumbnail slide={master} size={doc.slideSize} assets={doc.assets} />
                      <span className="block truncate px-1.5 py-1 text-xs text-ink-soft">{master.name}</span>
                    </button>
                  </ContextMenu.Trigger>
                  <ContextMenu.Portal>
                    <ContextMenu.Content className={menuContent}>
                      <ContextMenu.Item className={menuItem} onSelect={() => applyMasterEverywhere(id)}><SquareStack aria-hidden />{t("masterEverywhere")}</ContextMenu.Item>
                      <ContextMenu.Item className={menuItem} onSelect={() => duplicateMaster(id)}><Copy aria-hidden />{t("duplicate")}</ContextMenu.Item>
                      <ContextMenu.Separator className={menuSeparator} />
                      <ContextMenu.Item className={menuItem} onSelect={() => deleteMaster(id)}><Trash2 aria-hidden />{t("delete")}</ContextMenu.Item>
                    </ContextMenu.Content>
                  </ContextMenu.Portal>
                </ContextMenu.Root>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** Says above the canvas that this is no ordinary slide. */
export function MasterBar({ doc, masterId }: { doc: PlanaDocument; masterId: string }) {
  const t = useT();
  const used = doc.slideOrder.filter((id) => doc.slides[id]?.masterId === masterId);
  return (
    <div role="status" className="flex shrink-0 items-center gap-2 border-b border-line bg-active px-3 py-1.5 text-accent-ink">
      <PanelsTopLeft aria-hidden className="size-4 shrink-0" />
      <span className="min-w-0 flex-1 truncate">{t(used.length === 0 ? "masterUnused" : "masterUsed", { n: used.length })}</span>
      {used.length === 0 && <button type="button" className="h-7 shrink-0 rounded-lg bg-canvas px-2.5 font-medium text-ink" onClick={() => applyMasterEverywhere(masterId)}>{t("masterEverywhere")}</button>}
      <button type="button" className="h-7 shrink-0 rounded-lg px-2.5 font-medium hover:bg-hover" onClick={() => showSlide(used[0] ?? doc.slideOrder[0] ?? "")}>{t("backToSlides")}</button>
    </div>
  );
}
