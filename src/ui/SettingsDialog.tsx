import { editorStore } from "@/editor/editorStore";
import { updateSettings, type Theme } from "@/editor/settings";
import type { Language } from "@/i18n/messages";
import { platform } from "@/platform";
import { useState } from "react";
import { AboutDialog } from "./AboutDialog";
import { useEditor, useSettings, useT } from "./hooks";
import { ShortcutsDialog } from "./ShortcutsDialog";
import { LiveDialog } from "./live/LiveDialog";
import { McpDialog } from "./mcp/McpDialog";
import { PluginsDialog } from "./plugins/PluginsDialog";
import { Button } from "./primitives/Button";
import { Row, Segmented } from "./primitives/Fields";
import { Modal } from "./primitives/Modal";
import { Toggle } from "./primitives/Toggle";

const PAGES = { about: AboutDialog, mcp: McpDialog, live: LiveDialog, plugins: PluginsDialog };

function Connection({ label, hint, onOpen }: { label: string; hint: string; onOpen: () => void }) {
  const t = useT();
  return (
    <div className="flex items-center justify-between gap-4 border-t border-line pt-4">
      <span>
        {label}
        <span className="block text-xs text-ink-soft">{hint}</span>
      </span>
      <Button variant="soft" aria-label={`${label}: ${t("mcpOpen")}`} onClick={onOpen}>{t("mcpOpen")}</Button>
    </div>
  );
}

const onOpenChange = (open: boolean) => {
  if (!open) editorStore.setState({ settingsOpen: null });
};

export function SettingsDialog() {
  const target = useEditor((s) => s.settingsOpen);
  const open = target !== null;
  const t = useT();
  const settings = useSettings((s) => s);
  const [page, setPage] = useState<keyof typeof PAGES | null>(null);
  const Page = page && PAGES[page];
  if (target === "shortcuts") return <ShortcutsDialog open onOpenChange={onOpenChange} />;
  if (Page) return <Page open={open} onOpenChange={(next) => (next ? undefined : setPage(null))} />;
  return (
    <Modal open={open} onOpenChange={onOpenChange} title={t("settings")}>
      <div className="grid gap-4">
        <Row label={t("theme")}>
          <Segmented<Theme>
            label={t("theme")}
            value={settings.theme}
            onChange={(theme) => updateSettings({ theme })}
            options={[{ value: "system", label: t("themeSystem") }, { value: "light", label: t("themeLight") }, { value: "dark", label: t("themeDark") }]}
          />
        </Row>
        <Row label={t("language")}>
          <Segmented<Language>
            label={t("language")}
            value={settings.language}
            onChange={(language) => updateSettings({ language })}
            options={[{ value: "ja", label: "日本語" }, { value: "en", label: "English" }]}
          />
        </Row>
        <Toggle label={t("effects")} hint={t("effectsHint")} checked={settings.effects} onChange={(effects) => updateSettings({ effects })} />
        <Connection label={t("shortcuts")} hint={t("shortcutsHint")} onOpen={() => editorStore.setState({ settingsOpen: "shortcuts" })} />
        {platform.mcp && <Connection label={t("mcp")} hint={t("mcpHint")} onOpen={() => setPage("mcp")} />}
        {platform.live && <Connection label={t("live")} hint={t("liveHint")} onOpen={() => setPage("live")} />}
        <Connection label={t("plugins")} hint={t("pluginsHint")} onOpen={() => setPage("plugins")} />
      </div>
      <div className="mt-6 flex justify-between">
        <Button className="-ml-3.5" onClick={() => setPage("about")}>{t("about")}</Button>
        <Button variant="primary" onClick={() => onOpenChange(false)}>{t("close")}</Button>
      </div>
    </Modal>
  );
}
