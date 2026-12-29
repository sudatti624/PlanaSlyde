import { Dialog } from "radix-ui";
import type { ReactNode } from "react";
import { cn } from "./cn";

interface ModalProps { open: boolean; onOpenChange: (open: boolean) => void; title: string; description?: string; wide?: boolean; children: ReactNode }

export const Modal = ({ open, onOpenChange, title, description, wide = false, children }: ModalProps) => (
  <Dialog.Root open={open} onOpenChange={onOpenChange}>
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-40 bg-[#20123f]/25 backdrop-blur-[2px]" />
      <Dialog.Content
        className={cn("fixed top-1/2 left-1/2 z-40 max-w-[calc(100vw-32px)] -translate-1/2 rounded-[24px] border border-line bg-popover p-6 shadow-float backdrop-blur-xl outline-none", wide ? "w-[720px]" : "w-[440px]")}
        {...(!description && { "aria-describedby": undefined })}
      >
        <Dialog.Title className="text-lg font-semibold tracking-tight">{title}</Dialog.Title>
        {description && <Dialog.Description className="mt-1.5 leading-relaxed text-ink-soft">{description}</Dialog.Description>}
        <div className="mt-5">{children}</div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>
);
