import { useState } from "react";
import { version } from "../../package.json";
import { useT } from "./hooks";
import { Logo } from "./Logo";
import { Button } from "./primitives/Button";
import { Modal } from "./primitives/Modal";

const SOURCE_URL = "https://github.com/sudatti624/PlanaSlyde";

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
