import { useState } from "react";
import { version } from "../../package.json";
import { checkForUpdate, installUpdate, updateStore } from "@/editor/updates";
import { updateSettings } from "@/editor/settings";
import { useStore } from "zustand";
import { useSettings, useT } from "./hooks";
import { Toggle } from "./primitives/Toggle";
import { Logo } from "./Logo";
import { Button } from "./primitives/Button";
import { Modal } from "./primitives/Modal";

const SOURCE_URL = "https://github.com/sudatti624/PlanaSlyde";

function Updates() {
  const t = useT();
  const { supported, state } = useStore(updateStore);
  const automatic = useSettings((s) => s.checkUpdates);
  if (!supported) return null;
  const busy = state.type === "checking" || state.type === "installing";
  return (
    <div className="mt-4 grid gap-3 rounded-2xl bg-field px-4 py-3">
      <div className="flex items-center justify-between gap-4">
        <p role="status">
          {state.type === "found" ? t("updateFound", { version: state.update.version }) : state.type === "installing" ? t("updateInstalling", { percent: Math.round(state.part * 100) })
            : state.type === "current" ? t("updateCurrent") : state.type === "failed" ? t("updateFailed") : t("updates")}
        </p>
        {state.type === "found"
          ? <Button variant="primary" onClick={() => void installUpdate()}>{t("updateInstall")}</Button>
          : <Button variant="soft" disabled={busy} onClick={() => void checkForUpdate()}>{t("updateCheck")}</Button>}
      </div>
      {state.type === "found" && state.update.notes && <p className="max-h-32 overflow-y-auto text-xs leading-relaxed whitespace-pre-wrap text-ink-soft select-text">{state.update.notes}</p>}
      <Toggle label={t("updateAutomatic")} hint={t("updateAutomaticHint")} checked={automatic} onChange={(checkUpdates) => updateSettings({ checkUpdates })} />
    </div>
  );
}

export function AboutDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useT();
  const [notices, setNotices] = useState<string | null>(null);
  // Over a megabyte of text, loaded only on request.
  const showNotices = () => void import("../../THIRD_PARTY_NOTICES.md?raw").then((m) => setNotices(m.default));
  return (
    <Modal open={open} onOpenChange={onOpenChange} title={t("about")} wide={notices !== null}>
      <div className="flex items-center gap-3">
        <Logo className="w-9" />
        <p className="font-medium">{t("aboutVersion", { version })}</p>
      </div>
      <p className="mt-4 leading-relaxed">{t("aboutLicense")}</p>
      <p className="mt-3 text-ink-soft">
        {t("aboutSource")}: <span className="text-ink select-text">{SOURCE_URL}</span>
      </p>
      <Updates />
      {notices !== null && (
        <pre role="region" aria-label={t("aboutNotices")} tabIndex={0} className="mt-4 h-[45vh] overflow-auto rounded-2xl bg-field p-4 font-sans text-xs whitespace-pre-wrap select-text">
          {notices}
        </pre>
      )}
      <div className="mt-6 flex justify-between">
        {notices === null ? <Button className="-ml-3.5" onClick={showNotices}>{t("aboutNotices")}</Button> : <span />}
        <Button variant="primary" onClick={() => onOpenChange(false)}>{t("close")}</Button>
      </div>
    </Modal>
  );
}
