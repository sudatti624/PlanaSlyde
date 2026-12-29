import { useEffect, useState, type ReactNode } from "react";
import { useStore } from "zustand";
import { notify } from "@/editor/editorStore";
import { liveStore, setLiveStatus } from "@/editor/live";
import { updateSettings } from "@/editor/settings";
import type { MessageKey } from "@/i18n/messages";
import { platform, type LiveBridge, type LiveRole, type LiveStatus } from "@/platform";
import { useSettings, useT } from "../hooks";
import { Button } from "../primitives/Button";
import { CopyField } from "../primitives/CopyField";
import { NumberInput, Segmented } from "../primitives/Fields";
import { Modal } from "../primitives/Modal";
import { Toggle } from "../primitives/Toggle";

const fail = (e: unknown) => {
  console.warn(e);
  notify("live", "err.unknown");
};
const refresh = () => platform.live?.status().then(setLiveStatus, fail);

const OPERATIONS = [
  ["next", "nextSlide"], ["back", "previousSlide"], ["start", "liveStart"], ["end", "endPresentation"], ["restart", "liveRestart"], ["media", "liveMedia"],
  ["goTo?number=1", "liveGoTo"], ["choose?number=1", "liveChoose"],
] as const satisfies readonly (readonly [string, MessageKey])[];

/** Connects OBS and control panels. Keys are visible once, right after they were made. */
export function LiveDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useT();
  const status = useStore(liveStore, (s) => s.status);
  const [created, setCreated] = useState<{ role: LiveRole; secret: string } | null>(null);
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 2000);
    return () => clearInterval(timer);
  }, []);
  const bridge = platform.live;
  if (!bridge || !status) return null;
  if (created) return <Created {...created} address={`127.0.0.1:${status.port}`} onClose={() => setCreated(null)} />;
  const create = (role: LiveRole) =>
    void bridge.createKey(role).then((secret) => {
      setCreated({ role, secret });
      void refresh();
    }, fail);
  return (
    <Modal open={open} onOpenChange={onOpenChange} title={t("live")} wide>
      <div className="-mr-3 grid max-h-[68vh] gap-6 overflow-y-auto pr-3">
        <Server bridge={bridge} status={status} />
        <Connection title={t("liveView")} hint={t("liveViewHint")} count={status.viewers} exists={status.hasViewKey} enabled={status.running} onCreate={() => create("view")}>
          <Options />
        </Connection>
        <Connection title={t("liveControl")} hint={t("liveControlHint")} count={status.controllers} exists={status.hasControlKey} enabled={status.running} onCreate={() => create("control")} />
      </div>
      <div className="mt-6 flex justify-end"><Button variant="primary" onClick={() => onOpenChange(false)}>{t("close")}</Button></div>
    </Modal>
  );
}

function Server({ bridge, status }: { bridge: LiveBridge; status: LiveStatus }) {
  const t = useT();
  // A taken port is reported by the status, which shows that nothing runs.
  const configure = (enabled: boolean, port: number) => void bridge.configure(enabled, port).then(setLiveStatus, () => void refresh());
  const failed = status.enabled && !status.running;
  return (
    <section className="grid gap-3" aria-label={t("liveEnable")}>
      <Toggle strong label={t("liveEnable")} hint={t("liveEnableHint")} checked={status.enabled} onChange={(on) => configure(on, status.port)} />
      <div className="flex items-center justify-between gap-4">
        <span className="flex items-center gap-1.5" role="status">
          <span className={`size-2 shrink-0 rounded-full ${status.running ? "bg-selection" : failed ? "bg-pink-accent" : "bg-active"}`} />
          {failed ? t("mcpFailed", { port: status.port }) : t(status.running ? "mcpRunning" : "mcpStopped")}
        </span>
        <span className="flex shrink-0 items-center gap-2 text-ink-soft">
          {t("mcpPort")}
          <NumberInput label={t("mcpPort")} value={status.port} min={1024} max={65535} onChange={(port) => configure(status.enabled, Math.round(port))} className="w-20 flex-none" />
        </span>
      </div>
    </section>
  );
}

function Connection({ title, hint, count, exists, enabled, onCreate, children }: { title: string; hint: string; count: number; exists: boolean; enabled: boolean; onCreate: () => void; children?: ReactNode }) {
  const t = useT();
  return (
    <section className="grid gap-3 border-t border-line pt-5" aria-label={title}>
      <div className="flex items-center justify-between gap-4">
        <h3 className="font-semibold">{title}</h3>
        <span className="text-xs text-ink-soft">{count > 0 ? t("liveConnected", { count }) : t("mcpNever")}</span>
      </div>
      <p className="leading-relaxed text-ink-soft">{hint}</p>
      <div className="flex items-center gap-3">
        <Button variant="soft" disabled={!enabled} onClick={onCreate}>{t(exists ? "liveRenew" : "liveCreate")}</Button>
        {exists && <span className="text-xs text-ink-soft">{t("liveRenewHint")}</span>}
      </div>
      {children}
    </section>
  );
}

function Options() {
  const t = useT();
  const { liveTransparent, liveSound, liveWindow } = useSettings((s) => s);
  return (
    <div className="mt-1 grid gap-3">
      <Toggle label={t("liveTransparent")} hint={t("liveTransparentHint")} checked={liveTransparent} onChange={(on) => updateSettings({ liveTransparent: on })} />
      <Toggle label={t("liveSound")} hint={t("liveSoundHint")} checked={liveSound} onChange={(on) => updateSettings({ liveSound: on })} />
      <Toggle label={t("liveWindow")} hint={t("liveWindowHint")} checked={liveWindow} onChange={(on) => updateSettings({ liveWindow: on })} />
    </div>
  );
}

function Created({ role, secret, address, onClose }: { role: LiveRole; secret: string; address: string; onClose: () => void }) {
  const t = useT();
  const [way, setWay] = useState<"address" | "socket">("address");
  const [operation, setOperation] = useState<string>(OPERATIONS[0][0]);
  const url = `http://${address}/api/${operation}${operation.includes("?") ? "&" : "?"}key=${secret}`;
  return (
    <Modal open onOpenChange={(open) => !open && onClose()} title={t(role === "view" ? "liveView" : "liveControl")} description={t("liveOnce")} wide>
      {role === "view" ? (
        <div className="grid gap-3">
          <p className="leading-relaxed">{t("liveViewSteps")}</p>
          <CopyField value={`http://${address}/?live#${secret}`} />
        </div>
      ) : (
        <div className="grid gap-3">
          <Segmented label={t("liveControl")} value={way} onChange={setWay} options={[{ value: "address", label: t("liveByAddress") }, { value: "socket", label: "WebSocket" }]} />
          {way === "address" ? (
            <>
              <p className="leading-relaxed">{t("liveControlSteps")}</p>
              <Segmented label={t("actions")} value={operation} onChange={setOperation} options={OPERATIONS.map(([value, label]) => ({ value, label: t(label) }))} />
              <CopyField key={url} value={url} />
              {operation.includes("?") && <p className="text-xs text-ink-soft">{t("liveNumber")}</p>}
            </>
          ) : (
            <>
              <p className="leading-relaxed">{t("liveSocketSteps")}</p>
              <CopyField value={`ws://${address}/ws`} />
              <CopyField value={JSON.stringify({ type: "hello", key: secret })} />
            </>
          )}
        </div>
      )}
      <div className="mt-6 flex justify-end"><Button variant="primary" onClick={onClose}>{t("mcpTokenDone")}</Button></div>
    </Modal>
  );
}
