import { ChevronRight, Plus } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useEffect, useState } from "react";
import { useStore } from "zustand";
import { notify } from "@/editor/editorStore";
import { disconnectAll, mcpStore, setMcpStatus, toolLabel } from "@/editor/mcp/session";
import { MCP_PERMISSIONS, platform, type McpBridge, type McpClient, type McpLevel, type McpPermission, type McpStatus } from "@/platform";
import { useSettings, useT } from "../hooks";
import { Button } from "../primitives/Button";
import { CopyField } from "../primitives/CopyField";
import { NumberInput, Segmented } from "../primitives/Fields";
import { menuContent, menuItem } from "../primitives/menu";
import { Modal } from "../primitives/Modal";
import { Toggle } from "../primitives/Toggle";
import { CLIENT_SETUPS, OTHER_SETUP } from "./clients";

const READ_ONLY = new Set<McpPermission>(["read", "preview"]);
const fail = (e: unknown) => {
  console.warn(e);
  notify("mcp", "err.unknown");
};
const refresh = () => platform.mcp?.status().then(setMcpStatus, fail);

interface Token { name: string; token: string }

export function McpDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useT();
  const status = useStore(mcpStore, (s) => s.status);
  const [token, setToken] = useState<Token | null>(null);
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 3000);
    return () => clearInterval(timer);
  }, []);
  const { mcp } = platform;
  if (!mcp || !status) return null;
  if (token) return <TokenDialog token={token} port={status.port} onClose={() => setToken(null)} />;
  return (
    <Modal open={open} onOpenChange={onOpenChange} title={t("mcp")} wide>
      <div className="-mr-3 grid max-h-[68vh] gap-6 overflow-y-auto pr-3">
        <Server mcp={mcp} status={status} />
        <Clients mcp={mcp} status={status} onToken={setToken} />
        <Log />
      </div>
      <div className="mt-6 flex justify-between">
        {status.running ? <Button variant="danger" className="-ml-3.5" onClick={() => void disconnectAll().catch(fail)}>{t("mcpDisconnect")}</Button> : <span />}
        <Button variant="primary" onClick={() => onOpenChange(false)}>{t("close")}</Button>
      </div>
    </Modal>
  );
}

function Server({ mcp, status }: { mcp: McpBridge; status: McpStatus }) {
  const t = useT();
  const [test, setTest] = useState<boolean | null>(null);
  const configure = (enabled: boolean, port: number) => {
    setTest(null);
    // A taken port is reported by the status, which shows that nothing runs.
    mcp.configure(enabled, port).then(setMcpStatus, () => void refresh());
  };
  const failed = status.enabled && !status.running;
  return (
    <section className="grid gap-3" aria-label={t("mcpEnable")}>
      <Toggle strong label={t("mcpEnable")} hint={t("mcpEnableHint")} checked={status.enabled} onChange={(on) => configure(on, status.port)} />
      <p className="rounded-2xl bg-field px-4 py-3 text-xs leading-relaxed">{t("mcpPrivacy")}</p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="flex items-center gap-1.5" role="status">
          <span className={`size-2 rounded-full ${status.running ? "bg-selection" : failed ? "bg-pink-accent" : "bg-active"}`} />
          {failed ? t("mcpFailed", { port: status.port }) : t(status.running ? "mcpRunning" : "mcpStopped")}
        </span>
        {status.running && <code className="rounded-lg bg-field px-2 py-1 text-xs select-text">{`http://127.0.0.1:${status.port}/mcp`}</code>}
        <span className="ml-auto flex items-center gap-2 text-ink-soft">
          {t("mcpPort")}
          <NumberInput label={t("mcpPort")} value={status.port} min={1024} max={65535} onChange={(port) => configure(status.enabled, Math.round(port))} className="w-20 flex-none" />
        </span>
        {status.running && <Button variant="soft" onClick={() => mcp.test().then(setTest, fail)}>{t("mcpTest")}</Button>}
        {test !== null && <span role="status" className="text-xs text-ink-soft">{t(test ? "mcpTestOk" : "mcpTestFailed")}</span>}
      </div>
    </section>
  );
}

function Clients({ mcp, status, onToken }: { mcp: McpBridge; status: McpStatus; onToken: (token: Token) => void }) {
  const t = useT();
  const add = (name: string) =>
    mcp.addClient(name).then(({ token }) => {
      void refresh();
      onToken({ name, token });
    }, fail);
  return (
    <section className="grid gap-2" aria-label={t("mcpClients")}>
      <div className="flex items-center justify-between">
        <h3 className="font-semibold">{t("mcpClients")}</h3>
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild><Button variant="soft"><Plus aria-hidden />{t("mcpAdd")}</Button></DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content align="end" sideOffset={6} className={menuContent}>
              {[...Object.keys(CLIENT_SETUPS), t("mcpAddOther")].map((name) => <DropdownMenu.Item key={name} className={menuItem} onSelect={() => add(name)}>{name}</DropdownMenu.Item>)}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </div>
      {status.clients.length === 0 && <p className="text-ink-soft">{t("mcpNoClients")}</p>}
      <ul className="grid gap-2">{status.clients.map((c) => <Client key={c.id} client={c} mcp={mcp} onToken={onToken} />)}</ul>
    </section>
  );
}

function Client({ client, mcp, onToken }: { client: McpClient; mcp: McpBridge; onToken: (token: Token) => void }) {
  const t = useT();
  const language = useSettings((s) => s.language);
  const [open, setOpen] = useState(false);
  const set = (permissions: McpClient["permissions"]) => void mcp.setPermissions(client.id, permissions).then(setMcpStatus, fail);
  const time = client.lastSeen && new Date(client.lastSeen).toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit" });
  return (
    <li className="rounded-2xl border border-line">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 px-4 py-3 text-left">
        <ChevronRight aria-hidden className={`size-4 text-ink-soft transition-transform ${open ? "rotate-90" : ""}`} />
        <span className="font-medium">{client.name}</span>
        <span className="ml-auto text-xs text-ink-soft">{time ? t("mcpLastSeen", { time }) : t("mcpNever")}</span>
      </button>
      {open && (
        <div className="grid gap-2 border-t border-line px-4 py-3">
          {MCP_PERMISSIONS.map((p) => (
            <div key={p} className="flex items-center justify-between gap-4">
              <span>{t(`perm.${p}`)}</span>
              <div className="flex w-52">
                <Segmented<McpLevel>
                  label={t(`perm.${p}`)}
                  value={client.permissions[p] ?? "deny"}
                  onChange={(level) => set({ ...client.permissions, [p]: level })}
                  options={[{ value: "allow", label: t("levelAllow") }, { value: "ask", label: t("levelAsk") }, { value: "deny", label: t("levelDeny") }]}
                />
              </div>
            </div>
          ))}
          <div className="mt-1 flex flex-wrap gap-2">
            <Button variant="soft" onClick={() => set(Object.fromEntries(MCP_PERMISSIONS.map((p) => [p, READ_ONLY.has(p) ? "allow" : "deny"])))}>{t("mcpReadOnly")}</Button>
            <Button variant="soft" onClick={() => void mcp.rotateToken(client.id).then(({ token }) => onToken({ name: client.name, token }), fail)}>{t("mcpRotate")}</Button>
            <Button variant="danger" onClick={() => void mcp.removeClient(client.id).then(setMcpStatus, fail)}>{t("mcpRemove")}</Button>
          </div>
        </div>
      )}
    </li>
  );
}

function Log() {
  const t = useT();
  const language = useSettings((s) => s.language);
  const log = useStore(mcpStore, (s) => s.log);
  return (
    <section className="grid gap-2" aria-label={t("mcpLog")}>
      <h3 className="font-semibold">{t("mcpLog")}</h3>
      {log.length === 0 && <p className="text-ink-soft">{t("mcpLogEmpty")}</p>}
      <ol className="grid max-h-52 gap-1 overflow-y-auto text-xs">
        {log.map((e) => (
          <li key={e.id} className="flex gap-3">
            <time className="text-ink-soft tabular-nums">{new Date(e.time).toLocaleTimeString(language)}</time>
            <span>{e.clientName}</span>
            <span className="font-medium">{toolLabel(e.tool)}</span>
            <span className="min-w-0 truncate text-ink-soft" title={e.detail ?? undefined}>{t(`outcome.${e.outcome}`)}{e.detail && `: ${e.detail}`}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function TokenDialog({ token: { name, token }, port, onClose }: { token: Token; port: number; onClose: () => void }) {
  const t = useT();
  const setup = CLIENT_SETUPS[name] ?? OTHER_SETUP;
  const [place, setPlace] = useState<{ program: string; file: string | null } | null>(null);
  const [installed, setInstalled] = useState<"no" | "yes" | "failed">("no");
  useEffect(() => void platform.mcp?.setup(name).then(setPlace, fail), [name]);
  const snippet = setup.snippet(`http://127.0.0.1:${port}/mcp`, token, place?.program ?? "");
  const install = () =>
    void platform.mcp?.install(name, token).then(() => setInstalled("yes"), (e: unknown) => {
      console.warn(e);
      setInstalled("failed");
    });
  return (
    <Modal open onOpenChange={(open) => !open && onClose()} title={t("mcpTokenTitle", { name })} description={t("mcpTokenOnce")} wide>
      {place?.file && (
        <div className="mb-5 grid gap-2 rounded-2xl bg-field px-4 py-3">
          <p className="leading-relaxed break-all">{t("mcpInstallHint", { file: place.file })}</p>
          <div className="flex items-center gap-3">
            <Button variant="primary" disabled={installed === "yes"} onClick={install}>{t("mcpInstall")}</Button>
            <span role="status">{installed === "yes" ? t("mcpInstalled", { name }) : installed === "failed" ? t("mcpInstallFailed") : ""}</span>
          </div>
        </div>
      )}
      <div className="grid gap-3">
        <p>{t(setup.hint, { file: setup.file })}</p>
        <CopyField value={snippet} />
        {!snippet.includes(token) && <CopyField value={token} />}
      </div>
      <div className="mt-6 flex justify-end"><Button variant="primary" onClick={onClose}>{t("mcpTokenDone")}</Button></div>
    </Modal>
  );
}
