import { Bot, Unplug, Undo2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useStore } from "zustand";
import { undoChange } from "@/editor/documentStore";
import { disconnectAll, mcpStore, toolLabel } from "@/editor/mcp/session";
import { TOOLS } from "@/editor/mcp/tools";
import { useDocumentState, useEditor, useT } from "../hooks";
import { Button } from "../primitives/Button";

const VISIBLE_MS = 8000;

/** Shows who is changing the presentation, and lets the user stop or undo it. */
export function McpActivity() {
  const t = useT();
  const latest = useStore(mcpStore, (s) => s.log[0]);
  const running = useStore(mcpStore, (s) => s.log.find((e) => e.outcome === "running"));
  const presenting = useEditor((s) => s.presenting !== null);
  const undoable = useDocumentState((s) => s.history?.past.at(-1)?.label === "hAi");
  const [hidden, setHidden] = useState<number | null>(null);
  const shown = running ?? latest;
  useEffect(() => {
    if (!latest || running) return;
    const timer = setTimeout(() => setHidden(latest.id), VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [latest, running]);
  if (!shown || presenting || (!running && hidden === shown.id)) return null;
  return (
    <div role="status" aria-label={t("mcp")} className="fixed top-29 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full border border-line bg-popover py-1.5 pr-1.5 pl-4 shadow-float">
      <Bot aria-hidden className={`size-4 text-selection ${running ? "animate-pulse" : ""}`} />
      <span className="font-medium">{t(running ? "mcpWorking" : TOOLS.find((x) => x.name === shown.tool)?.readOnly ? "mcpRead" : "mcpWorked", { name: shown.clientName })}</span>
      <span className="text-ink-soft">{toolLabel(shown.tool)}</span>
      {undoable && !running && <Button size="small" className="w-auto px-2" onClick={undoChange}><Undo2 aria-hidden />{t("mcpUndo")}</Button>}
      <Button size="small" variant="danger" className="w-auto px-2" onClick={() => void disconnectAll()}><Unplug aria-hidden />{t("mcpDisconnect")}</Button>
    </div>
  );
}
