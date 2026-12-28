import { useState, type DragEvent } from "react";
import { cn } from "./cn";

const TYPE = "application/x-planaslyde-order";

/** Lets the rows of a list be dragged to another place. The menus offer the same for the keyboard. */
export function useReorder(onMove: (from: number, to: number) => void) {
  const [from, setFrom] = useState<number | null>(null);
  /** The gap in which the row would land, counted from the top. */
  const [gap, setGap] = useState<number | null>(null);
  const end = () => {
    setFrom(null);
    setGap(null);
  };
  const gapAt = (e: DragEvent, index: number) => {
    const r = e.currentTarget.getBoundingClientRect();
    return e.clientY > r.top + r.height / 2 ? index + 1 : index;
  };
  return {
    from,
    gap,
    source: (index: number) => ({
      draggable: true,
      onDragStart: (e: DragEvent) => {
        e.dataTransfer.setData(TYPE, String(index));
        e.dataTransfer.effectAllowed = "move";
        setFrom(index);
      },
      onDragEnd: end,
    }),
    row: (index: number) => ({
      onDragOver: (e: DragEvent) => {
        if (from === null) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        setGap(gapAt(e, index));
      },
      onDrop: (e: DragEvent) => {
        if (from === null) return;
        e.preventDefault();
        e.stopPropagation();
        const target = gapAt(e, index);
        end();
        const to = target > from ? target - 1 : target;
        if (to !== from) onMove(from, to);
      },
    }),
  };
}
export type Reorder = ReturnType<typeof useReorder>;

/** Marks where the row lands: above this row, or below it when the pointer is in its lower half. */
export function DropLine({ reorder: { from, gap }, index, className }: { reorder: Reorder; index: number; className?: string }) {
  if (from === null || gap === null || gap === from || gap === from + 1) return null;
  if (gap !== index && gap !== index + 1) return null;
  // Every gap touches two rows. The upper one draws it only at the end of the list.
  return gap === index
    ? <span aria-hidden className={cn("pointer-events-none absolute inset-x-1 z-10 h-1 rounded-full bg-selection", className)} />
    : <span aria-hidden className="pointer-events-none absolute inset-x-1 -bottom-0.5 z-10 hidden h-1 rounded-full bg-selection [li:last-child>&]:block" />;
}
