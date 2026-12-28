import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { updateSettings } from "@/editor/settings";
import { useSettings, useT } from "../hooks";

/** `hideTitle` is for sections whose only control already carries the same name. */
export const Section = ({ title, hideTitle = false, children }: { title: string; hideTitle?: boolean; children: ReactNode }) => (
  <section className="grid gap-2.5 border-line px-4 py-4 not-first:border-t first:pt-2" aria-label={title}>
    {!hideTitle && <h3 className="font-semibold">{title}</h3>}
    {children}
  </section>
);

/** The third step of every tool: exact values, hidden until asked for. The choice is remembered. */
export function Advanced({ children }: { children: ReactNode }) {
  const t = useT();
  const open = useSettings((s) => s.advanced);
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => updateSettings({ advanced: !open })}
        className="-mx-1 flex h-8 items-center gap-1 rounded-lg px-1 text-ink-soft transition-colors hover:text-ink"
      >
        <ChevronRight aria-hidden className={`size-3.5 transition-transform ${open ? "rotate-90" : ""}`} />
        {t("advanced")}
      </button>
      {open && children}
    </>
  );
}
