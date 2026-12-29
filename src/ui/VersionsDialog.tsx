import { useEffect, useState } from "react";
import { clearVersions, keepVersion, listVersions, openVersion } from "@/editor/project";
import { editorStore } from "@/editor/editorStore";
import type { ProjectVersion } from "@/platform";
import { useDocumentState, useEditor, useSettings, useT } from "./hooks";
import { Button } from "./primitives/Button";
import { Modal } from "./primitives/Modal";

const close = () => editorStore.setState({ versionsOpen: false });

export function VersionsDialog() {
  const t = useT();
  const open = useEditor((s) => s.versionsOpen);
  return (
    <Modal open={open} onOpenChange={(next) => !next && close()} title={t("versions")} description={t("versionsHint")}>
      <Versions />
    </Modal>
  );
}

function Versions() {
  const t = useT();
  const language = useSettings((s) => s.language);
  const path = useDocumentState((s) => s.path);
  const [versions, setVersions] = useState<readonly ProjectVersion[] | null>(null);
  const [clearing, setClearing] = useState(false);
  useEffect(() => {
    let current = true;
    void listVersions().then((list) => current && setVersions(list));
    return () => void (current = false);
  }, [path]);
  const date = new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" });
  const size = new Intl.NumberFormat(language, { maximumFractionDigits: 1 });
  const refresh = (work: Promise<unknown>) => void work.then(listVersions).then(setVersions);
  return (
    <>
      <ul aria-label={t("versions")} className="-mx-2 grid max-h-[44vh] gap-1 overflow-y-auto px-2">
        {versions?.map((v) => (
          <li key={v.id} className="flex h-11 items-center gap-3 rounded-xl bg-field px-3">
            <span className="flex-1">{date.format(v.id)}</span>
            <span className="text-xs text-ink-soft tabular-nums">{size.format(v.size / 1024 / 1024)} MB</span>
            <Button className="h-8" onClick={() => {
              close();
              void openVersion(v.id);
            }}>{t("versionOpen")}</Button>
          </li>
        ))}
        {versions?.length === 0 && <li className="py-4 text-center text-ink-soft">{t(path ? "versionsNone" : "versionsUnsaved")}</li>}
      </ul>
      <div className="mt-6 flex justify-between">
        <Button className="-ml-3.5" variant={clearing ? "danger" : "ghost"} disabled={!versions?.length} onBlur={() => setClearing(false)}
          onClick={() => {
            if (clearing) refresh(clearVersions());
            setClearing(!clearing);
          }}>{t(clearing ? "versionsClearSure" : "versionsClear")}</Button>
        <Button variant="soft" onClick={() => refresh(keepVersion())}>{t("versionKeep")}</Button>
      </div>
    </>
  );
}
