import { Tooltip } from "radix-ui";
import type { ReactNode } from "react";

interface TipProps { label: string; shortcut?: string | undefined; side?: "top" | "bottom" | "left" | "right" | undefined; children: ReactNode }

export const Tip = ({ label, shortcut, side = "bottom", children }: TipProps) => (
  <Tooltip.Root>
    <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
    <Tooltip.Portal>
      <Tooltip.Content side={side} sideOffset={8} className="z-50 flex items-center gap-2 rounded-lg bg-ink px-2.5 py-1.5 text-xs text-canvas shadow-float">
        {label}
        {shortcut && <kbd className="font-sans opacity-60">{shortcut}</kbd>}
      </Tooltip.Content>
    </Tooltip.Portal>
  </Tooltip.Root>
);
