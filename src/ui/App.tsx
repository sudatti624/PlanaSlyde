import { Tooltip } from "radix-ui";
import { useEffect, useState } from "react";
import { hasUnsavedChanges } from "@/editor/documentStore";
import { platform } from "@/platform";
import { editorStore } from "@/editor/editorStore";
import { CommandPalette } from "./CommandPalette";
import { VersionsDialog } from "./VersionsDialog";
import { EditorScreen } from "./editor/EditorScreen";
import { ExportDialog } from "./ExportDialog";
import { HomeScreen } from "./home/HomeScreen";
import { useDocumentState, useEditor, useSettings, useT } from "./hooks";
import { McpActivity } from "./mcp/McpActivity";
import { McpApproval } from "./mcp/McpApproval";
import { Notices } from "./Notices";
import { Presentation } from "./present/Presentation";
import { RecoveryDialog } from "./RecoveryDialog";
import { SettingsDialog } from "./SettingsDialog";
import { UnsavedDialog } from "./UnsavedDialog";

const darkQuery = window.matchMedia("(prefers-color-scheme: dark)");

function useAppearance(): boolean {
  const { theme, effects, language } = useSettings((s) => s);
  const [systemDark, setSystemDark] = useState(darkQuery.matches);
  useEffect(() => {
    const update = () => setSystemDark(darkQuery.matches);
    darkQuery.addEventListener("change", update);
    return () => darkQuery.removeEventListener("change", update);
  }, []);
  const dark = theme === "dark" || (theme === "system" && systemDark);
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    document.documentElement.classList.toggle("no-effects", !effects);
    document.documentElement.lang = language;
  }, [dark, effects, language]);
  useEffect(() => platform.setTheme(theme === "system" ? null : theme), [theme]);
  return dark;
}

function useWindowTitle() {
  const t = useT();
  const title = useDocumentState((s) => s.history?.present.title);
  const unsaved = useDocumentState(hasUnsavedChanges);
  useEffect(() => platform.setTitle(title === undefined ? "PlanaSlyde" : `${unsaved ? "● " : ""}${title} — PlanaSlyde`), [title, unsaved, t]);
}

const openSettings = () => editorStore.setState({ settingsOpen: "main" });

export function App() {
  const screen = useEditor((s) => s.screen);
  const dark = useAppearance();
  useWindowTitle();
  return (
    <Tooltip.Provider delayDuration={450}>
      <div className="mesh h-full">
        {screen === "home" ? <div className="dots h-full"><HomeScreen onOpenSettings={openSettings} /></div> : <EditorScreen dark={dark} onOpenSettings={openSettings} />}
      </div>
      <Presentation />
      <SettingsDialog />
      {screen === "editor" && <CommandPalette />}
      <VersionsDialog />
      <ExportDialog />
      <UnsavedDialog />
      <RecoveryDialog />
      <McpApproval />
      <McpActivity />
      <Notices />
    </Tooltip.Provider>
  );
}
