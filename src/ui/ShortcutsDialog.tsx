import { RotateCcw } from "lucide-react";
import { useState } from "react";
import { comboOf, commandFor, COMMAND_GROUPS, COMMANDS, isAllowed, keyOf, setShortcut } from "@/editor/commands";
import { updateSettings } from "@/editor/settings";
import { useSettings, useT } from "./hooks";
import { Button, IconButton } from "./primitives/Button";
import { cn } from "./primitives/cn";
import { Modal } from "./primitives/Modal";

export function ShortcutsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useT();
  const own = useSettings((s) => s.shortcuts);
  const [recording, setRecording] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  const record = (id: string, combo: string) => {
    if (!isAllowed(combo)) return setMessage(t("shortcutFixed", { key: combo }));
    const other = commandFor(combo);
    setMessage(other && other.id !== id ? t("shortcutMoved", { key: combo, name: t(other.label) }) : "");
    setShortcut(id, combo);
    setRecording(null);
  };
  return (
    <Modal open={open} onOpenChange={onOpenChange} title={t("shortcuts")} description={t("shortcutsHint")}>
      <div className="-mx-2 grid max-h-[56vh] gap-4 overflow-y-auto px-2">
        {COMMAND_GROUPS.map((group) => (
          <section key={group} aria-label={t(`commands.${group}`)}>
            <h3 className="mb-1 text-xs font-semibold text-ink-soft">{t(`commands.${group}`)}</h3>
            {COMMANDS.filter((c) => c.group === group).map((c) => {
              const key = keyOf(c.id, own);
              const active = recording === c.id;
              return (
                <div key={c.id} className="flex h-10 items-center gap-2">
                  <span className="min-w-0 flex-1 truncate">{t(c.label)}</span>
                  {c.id in own && <IconButton size="small" icon={RotateCcw} label={`${t("shortcutReset")}: ${t(c.label)}`} onClick={() => setShortcut(c.id, undefined)} />}
                  <button
                    type="button" aria-label={`${t(c.label)}: ${key ?? t("shortcutNone")}`} aria-pressed={active}
                    className={cn("h-8 w-36 rounded-[10px] bg-field px-2 text-xs transition-colors hover:bg-hover aria-pressed:ring-2 aria-pressed:ring-selection", !key && !active && "text-ink-soft")}
                    onClick={() => {
                      setMessage("");
                      setRecording(active ? null : c.id);
                    }}
                    onBlur={() => setRecording((r) => (r === c.id ? null : r))}
                    onKeyDown={(e) => {
                      if (!active || e.key === "Tab") return;
                      e.preventDefault();
                      e.stopPropagation();
                      if (e.key === "Escape") setRecording(null);
                      else if (e.key === "Backspace" || e.key === "Delete") {
                        setShortcut(c.id, null);
                        setRecording(null);
                      } else {
                        const combo = comboOf(e.nativeEvent);
                        if (combo) record(c.id, combo);
                      }
                    }}
                  >
                    {active ? t("shortcutPress") : (key ?? t("shortcutNone"))}
                  </button>
                </div>
              );
            })}
          </section>
        ))}
      </div>
      <p role="status" className="mt-3 min-h-5 text-xs text-ink-soft">{message}</p>
      <div className="mt-3 flex justify-between">
        <Button className="-ml-3.5" disabled={Object.keys(own).length === 0} onClick={() => updateSettings({ shortcuts: {} })}>{t("shortcutsReset")}</Button>
        <Button variant="primary" onClick={() => onOpenChange(false)}>{t("close")}</Button>
      </div>
    </Modal>
  );
}
