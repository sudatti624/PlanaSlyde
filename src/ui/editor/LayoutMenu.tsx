import { ChevronDown } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { addSlide } from "@/editor/actions";
import { SLIDE_LAYOUTS, type SlideLayout } from "@/engine/layouts";
import type { MessageKey } from "@/i18n/messages";
import { useT } from "../hooks";
import { Button } from "../primitives/Button";
import { menuContent } from "../primitives/menu";

const LABELS: Record<SlideLayout, MessageKey> = { blank: "layoutBlank", cover: "layoutCover", content: "layoutContent", columns: "layoutColumns", statement: "layoutStatement" };

/** Bars in place of the texts: x, y, width, height on a slide of 64 × 36. */
const BARS: Record<SlideLayout, readonly (readonly [number, number, number, number])[]> = {
  blank: [],
  cover: [[6, 13, 40, 6], [6, 23, 26, 2.5]],
  content: [[6, 5, 34, 4], [6, 14, 50, 2.5], [6, 19, 50, 2.5], [6, 24, 32, 2.5]],
  columns: [[6, 5, 34, 4], [6, 14, 23, 2.5], [6, 19, 23, 2.5], [6, 24, 15, 2.5], [35, 14, 23, 2.5], [35, 19, 23, 2.5], [35, 24, 15, 2.5]],
  statement: [[10, 15, 44, 6]],
};

/** New slides with places for a title and texts. */
export function LayoutMenu() {
  const t = useT();
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button className="px-1" aria-label={t("chooseLayout")} title={t("chooseLayout")}><ChevronDown className="!size-3.5 text-ink-soft" aria-hidden /></Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="start" sideOffset={6} className={`${menuContent} grid grid-cols-3 gap-1`} onCloseAutoFocus={(e) => e.preventDefault()}>
          {SLIDE_LAYOUTS.map((layout) => (
            <DropdownMenu.Item key={layout} className="flex cursor-default flex-col items-center gap-1.5 rounded-control px-2.5 py-2 outline-none data-[highlighted]:bg-hover" onSelect={() => addSlide(layout)}>
              <svg viewBox="0 0 64 36" className="w-24 rounded-md border border-line bg-panel text-ink-soft" aria-hidden>
                {BARS[layout].map(([x, y, width, height]) => <rect key={`${x},${y}`} x={x} y={y} width={width} height={height} rx={1} fill="currentColor" />)}
              </svg>
              <span className="text-xs whitespace-nowrap">{t(LABELS[layout])}</span>
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
