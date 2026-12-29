import { Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { useStore } from "zustand";
import { PLUGIN_LIMITS, readManifest, type PluginManifest } from "@/editor/plugins/manifest";
import { enablePlugin, installPlugin, pluginStore, removePlugin } from "@/editor/plugins/plugins";
import { useT } from "../hooks";
import { Button, IconButton } from "../primitives/Button";
import { Modal } from "../primitives/Modal";
import { Toggle } from "../primitives/Toggle";

function Permissions({ manifest }: { manifest: PluginManifest }) {
  const t = useT();
  return (
    <ul className="grid list-disc gap-1 pl-5">
      {manifest.permissions.map((p) => <li key={p}>{t(`perm.${p}`)}</li>)}
      {manifest.permissions.length === 0 && <li>{t("pluginNoPermissions")}</li>}
    </ul>
  );
}

interface Props { open: boolean; onOpenChange: (open: boolean) => void }

export function PluginsDialog({ open, onOpenChange }: Props) {
  const t = useT();
  const plugins = useStore(pluginStore, (s) => s.plugins);
  const [candidate, setCandidate] = useState<{ source: string; manifest: PluginManifest } | null>(null);
  const [problem, setProblem] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const read = async (file: File) => {
    const source = file.size <= PLUGIN_LIMITS.source * 3 ? await file.text() : "";
    const manifest = readManifest(source);
    setProblem(!manifest);
    if (manifest) setCandidate({ source, manifest });
  };

  if (candidate) {
    const { manifest, source } = candidate;
    const old = plugins.find((p) => p.manifest.id === manifest.id);
    return (
      <Modal open={open} onOpenChange={() => setCandidate(null)} title={t(old ? "pluginReplace" : "pluginAdd")}>
        <div className="grid gap-4">
          <div>
            <p className="font-medium break-words">{manifest.name} {manifest.version}</p>
            {manifest.author && <p className="text-xs text-ink-soft">{manifest.author}</p>}
            {manifest.description && <p className="mt-2 leading-relaxed break-words">{manifest.description}</p>}
          </div>
          <div className="grid gap-2 rounded-2xl bg-field px-4 py-3">
            <p className="font-medium">{t("pluginAsks")}</p>
            <Permissions manifest={manifest} />
          </div>
          <p className="text-xs leading-relaxed text-ink-soft">{t("pluginSafety")}</p>
        </div>
        <div className="mt-6 flex justify-end gap-2">
          <Button onClick={() => setCandidate(null)}>{t("cancel")}</Button>
          <Button variant="primary" onClick={() => {
            setProblem(!installPlugin(source));
            setCandidate(null);
          }}>{t("pluginAllow")}</Button>
        </div>
      </Modal>
    );
  }
  return (
    <Modal open={open} onOpenChange={onOpenChange} title={t("plugins")}>
      <p className="leading-relaxed text-ink-soft">{t("pluginsAbout")}</p>
      <ul className="mt-4 grid gap-3">
        {plugins.map(({ manifest, enabled }) => (
          <li key={manifest.id} className="flex items-start gap-3 rounded-2xl bg-field px-4 py-3">
            <div className="min-w-0 flex-1">
              <Toggle strong label={`${manifest.name} ${manifest.version}`} hint={manifest.commands.map((c) => c.name).join(" / ")} checked={enabled} onChange={(on) => enablePlugin(manifest.id, on)} />
              <details className="mt-2 text-xs text-ink-soft">
                <summary>{t("pluginPermissions")}</summary>
                <div className="mt-1"><Permissions manifest={manifest} /></div>
              </details>
            </div>
            <IconButton icon={Trash2} size="small" label={t("pluginRemove", { name: manifest.name })} onClick={() => removePlugin(manifest.id)} />
          </li>
        ))}
      </ul>
      {problem && <p role="alert" className="mt-4">{t("pluginUnreadable")}</p>}
      <input ref={input} type="file" accept=".js" className="hidden" aria-label={t("pluginAdd")} onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (file) void read(file);
      }} />
      <div className="mt-6 flex justify-between">
        <Button variant="soft" onClick={() => input.current?.click()}>{t("pluginAdd")}</Button>
        <Button variant="primary" onClick={() => onOpenChange(false)}>{t("close")}</Button>
      </div>
    </Modal>
  );
}
