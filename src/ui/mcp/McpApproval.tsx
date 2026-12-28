import { useStore } from "zustand";
import { affectedNames, mcpStore, setMcpStatus, toolLabel } from "@/editor/mcp/session";
import { platform } from "@/platform";
import { useT } from "../hooks";
import { Button } from "../primitives/Button";
import { Modal } from "../primitives/Modal";

/** Asks about one call at a time. Closing the question refuses it. */
export function McpApproval() {
  const t = useT();
  const approval = useStore(mcpStore, (s) => s.approvals[0]);
  if (!approval) return null;
  const { call, answer } = approval;
  const names = affectedNames(call);
  const always = () => {
    const client = mcpStore.getState().status?.clients.find((c) => c.id === call.clientId);
    if (client && platform.mcp) platform.mcp.setPermissions(client.id, { ...client.permissions, [call.permission]: "allow" }).then(setMcpStatus, console.warn);
    answer(true);
  };
  return (
    <Modal open onOpenChange={(open) => !open && answer(false)} title={t("mcpAskTitle", { name: call.clientName })} description={t(`perm.${call.permission}`)}>
      <p className="font-medium">{toolLabel(call.tool)}</p>
      {names.length > 0 && (
        <ul aria-label={t("mcpAffects")} className="mt-2 grid max-h-40 gap-1 overflow-y-auto">
          {names.map((name, i) => <li key={i} className="truncate rounded-lg bg-field px-3 py-1.5">{name}</li>)}
        </ul>
      )}
      <pre className="mt-2 max-h-32 overflow-auto rounded-2xl bg-field p-3 text-xs whitespace-pre-wrap select-text">{JSON.stringify(call.arguments, null, 2).slice(0, 4000)}</pre>
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        {/* First, so that a stray Enter refuses. */}
        <Button variant="soft" autoFocus onClick={() => answer(false)}>{t("mcpRefuse")}</Button>
        <Button onClick={always}>{t("mcpAllowAlways")}</Button>
        <Button variant="primary" onClick={() => answer(true)}>{t("mcpAllowOnce")}</Button>
      </div>
    </Modal>
  );
}
