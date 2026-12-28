import { useDocument, useEditor, useT } from "./hooks";
import { Button } from "./primitives/Button";
import { Modal } from "./primitives/Modal";
import { platform } from "@/platform";

export function UnsavedDialog() {
  const t = useT();
  const answer = useEditor((s) => s.confirm);
  const name = useDocument()?.title ?? "";
  return (
    <Modal open={answer !== null} onOpenChange={(open) => !open && answer?.("cancel")} title={t("unsavedTitle")} description={t("unsavedBody", { name })}>
      <div className="flex justify-end gap-2">
        <Button variant="danger" className="mr-auto" onClick={() => answer?.("discard")}>{t("dontSave")}</Button>
        <Button variant="soft" onClick={() => answer?.("cancel")}>{t("cancel")}</Button>
        {platform.hasFiles && <Button variant="primary" onClick={() => answer?.("save")}>{t("save")}</Button>}
      </div>
    </Modal>
  );
}
