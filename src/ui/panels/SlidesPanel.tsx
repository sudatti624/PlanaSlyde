import { ArrowDown, ArrowUp, Copy, Plus, Trash2 } from "lucide-react";
import { ContextMenu } from "radix-ui";
import { memo, useEffect, useRef, useState } from "react";
import { addSlide, deleteSlide, duplicateSlide, moveSlide } from "@/editor/actions";
import { showSlide } from "@/editor/editorStore";
import { renderThumbnail } from "@/editor/thumbnails";
import type { PlanaDocument, Slide } from "@/engine/model";
import { useDocument, useEditor, useT } from "../hooks";
import { Button } from "../primitives/Button";
import { cn } from "../primitives/cn";
import { DropLine, useReorder, type Reorder } from "../primitives/reorder";
import { menuContent, menuItem, menuSeparator } from "../primitives/menu";

interface ThumbnailProps { slide: Slide; size: PlanaDocument["slideSize"]; assets: PlanaDocument["assets"] }

/** Drawn by the canvas renderer, only while it is scrolled into view. */
const Thumbnail = memo(function Thumbnail({ slide, size, assets }: ThumbnailProps) {
  const holder = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!holder.current) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry?.isIntersecting ?? false), { rootMargin: "200px" });
    observer.observe(holder.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!visible) return;
    let active = true;
    const timer = setTimeout(() => {
      void renderThumbnail(slide, { slideSize: size, assets }).then((canvas) => {
        if (!active || !canvas) return;
        canvas.className = "block size-full";
        holder.current?.replaceChildren(canvas);
      });
    }, 120);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [slide, size, assets, visible]);
  return <span ref={holder} className="block w-full overflow-hidden rounded-[10px] bg-white outline outline-line" style={{ aspectRatio: size.width / size.height }} />;
});

function SlideItem({ slide, index, count, current, connected, document: doc, reorder }: { reorder: Reorder; slide: Slide; index: number; count: number; current: boolean; connected: boolean; document: PlanaDocument }) {
  const t = useT();
  const item = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (current) item.current?.scrollIntoView({ block: "nearest" });
  }, [current]);
  return (
    <li ref={item} className="relative pb-5 last:pb-2" {...reorder.row(index)}>
      <DropLine reorder={reorder} index={index} className="-top-1" />
      <ContextMenu.Root>
        <ContextMenu.Trigger asChild>
          <button
            type="button"
            aria-label={`${slide.name} (${index + 1}/${count})`}
            aria-current={current}
            onClick={() => showSlide(slide.id)}
            {...reorder.source(index)}
            className={cn("block w-full rounded-[13px] border-2 border-transparent p-0.5 transition-[border-color,box-shadow] hover:border-active", current && "border-selection shadow-float hover:border-selection")}
          >
            <Thumbnail slide={slide} size={doc.slideSize} assets={doc.assets} />
          </button>
        </ContextMenu.Trigger>
        <ContextMenu.Portal>
          <ContextMenu.Content className={menuContent}>
            <ContextMenu.Item className={menuItem} onSelect={() => duplicateSlide(slide.id)}><Copy aria-hidden />{t("duplicate")}</ContextMenu.Item>
            <ContextMenu.Item className={menuItem} disabled={index === 0} onSelect={() => moveSlide(slide.id, index - 1)}><ArrowUp aria-hidden />{t("moveUp")}</ContextMenu.Item>
            <ContextMenu.Item className={menuItem} disabled={index === count - 1} onSelect={() => moveSlide(slide.id, index + 1)}><ArrowDown aria-hidden />{t("moveDown")}</ContextMenu.Item>
            <ContextMenu.Separator className={menuSeparator} />
            <ContextMenu.Item className={menuItem} disabled={count === 1} onSelect={() => deleteSlide(slide.id)}><Trash2 aria-hidden />{t("delete")}</ContextMenu.Item>
          </ContextMenu.Content>
        </ContextMenu.Portal>
      </ContextMenu.Root>
      <span aria-hidden className={cn("absolute top-2.5 left-2.5 grid h-5 min-w-5 place-items-center rounded-full bg-white/85 px-1.5 text-[11px] font-semibold text-[#202020] tabular-nums shadow-sm", current && "bg-selection text-white")}>
        {index + 1}
      </span>
      {connected && (
        // The connection to the next slide, as in the flow.
        <svg aria-hidden viewBox="0 0 20 22" className="absolute bottom-0 left-1/2 h-[22px] w-5 -translate-x-1/2 text-selection">
          <path d="M10 3v16" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" opacity=".55" />
          <circle cx="10" cy="3" r="2.6" fill="#FF5798" />
          <circle cx="10" cy="19" r="2.6" fill="currentColor" />
        </svg>
      )}
    </li>
  );
}

export function SlidesPanel({ ready }: { ready: boolean }) {
  const t = useT();
  const doc = useDocument();
  const slideId = useEditor((s) => s.slideId);
  const reorder = useReorder((from, to) => {
    const id = doc?.slideOrder[from];
    if (id) moveSlide(id, to);
  });
  if (!doc) return null;
  return (
    <div className="flex h-full flex-col">
      <ol className="min-h-0 flex-1 overflow-y-auto px-3 pt-1">
        {ready && doc.slideOrder.map((id, index) => {
          const slide = doc.slides[id];
          return slide && <SlideItem key={id} reorder={reorder} slide={slide} index={index} count={doc.slideOrder.length} current={id === slideId} connected={doc.flow.edges.some((e) => e.from === id && e.to === doc.slideOrder[index + 1])} document={doc} />;
        })}
      </ol>
      <div className="p-3 pt-2">
        <Button variant="soft" className="w-full" onClick={addSlide}><Plus aria-hidden />{t("addSlide")}</Button>
      </div>
    </div>
  );
}
