import { discardRecovery, restoreRecovery } from "@/editor/project";
import { useEditor, useSettings, useT } from "./hooks";
import { Button } from "./primitives/Button";
import { Modal } from "./primitives/Modal";

export function RecoveryDialog() {
  const t = useT();
  const language = useSettings((s) => s.language);
  const recovery = useEditor((s) => s.recovery);
  const time = recovery ? new Date(recovery.savedAt).toLocaleString(language, { dateStyle: "medium", timeStyle: "short" }) : "";
  // Closing without an answer keeps the copy and asks again at the next start.
  return (
    <Modal open={recovery !== null} onOpenChange={(open) => !open && discardRecovery(false)} title={t("recoveryTitle")} description={t("recoveryBody", { time })}>
      <div className="flex justify-end gap-2">
        <Button variant="danger" className="mr-auto" onClick={() => discardRecovery(true)}>{t("recoveryDiscard")}</Button>
        <Button variant="soft" onClick={() => discardRecovery(false)}>{t("recoveryLater")}</Button>
        <Button variant="primary" onClick={() => void restoreRecovery()}>{t("recoveryRestore")}</Button>
      </div>
    </Modal>
  );
}
