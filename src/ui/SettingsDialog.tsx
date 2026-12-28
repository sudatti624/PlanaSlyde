import { Switch } from "radix-ui";
import { updateSettings, type Theme } from "@/editor/settings";
import type { Language } from "@/i18n/messages";
import { platform } from "@/platform";
import { useState } from "react";
import { AboutDialog } from "./AboutDialog";
import { useSettings, useT } from "./hooks";
import { McpDialog } from "./mcp/McpDialog";
import { Button } from "./primitives/Button";
import { Row, Segmented } from "./primitives/Fields";
import { Modal } from "./primitives/Modal";

export function SettingsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useT();
  const settings = useSettings((s) => s);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [mcpOpen, setMcpOpen] = useState(false);
  if (mcpOpen) return <McpDialog open={open} onOpenChange={(next) => (next ? undefined : setMcpOpen(false))} />;
  if (aboutOpen) return <AboutDialog open={open} onOpenChange={(next) => (next ? undefined : setAboutOpen(false))} />;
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
        <label className="flex items-center justify-between gap-4">
          <span>
            {t("effects")}
            <span className="block text-xs text-ink-soft">{t("effectsHint")}</span>
          </span>
          <Switch.Root
            checked={settings.effects}
            onCheckedChange={(effects) => updateSettings({ effects })}
            className="h-6 w-10 shrink-0 rounded-full bg-active p-0.5 transition-colors data-[state=checked]:bg-selection"
          >
            <Switch.Thumb className="block size-5 rounded-full bg-white shadow transition-transform data-[state=checked]:translate-x-4" />
          </Switch.Root>
        </label>
        {platform.mcp && (
          <div className="flex items-center justify-between gap-4 border-t border-line pt-4">
            <span>
              {t("mcp")}
              <span className="block text-xs text-ink-soft">{t("mcpHint")}</span>
            </span>
            <Button variant="soft" onClick={() => setMcpOpen(true)}>{t("mcpOpen")}</Button>
          </div>
        )}
      </div>
      <div className="mt-6 flex justify-between">
        <Button className="-ml-3.5" onClick={() => setAboutOpen(true)}>{t("about")}</Button>
        <Button variant="primary" onClick={() => onOpenChange(false)}>{t("close")}</Button>
      </div>
    </Modal>
  );
}
