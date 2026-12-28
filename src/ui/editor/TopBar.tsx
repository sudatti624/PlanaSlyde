import { Check, ChevronDown, FileOutput, FolderOpen, Home, PanelBottom, PanelLeft, PanelRight, Play, Redo2, Save, SaveAll, Settings, SkipForward, Undo2 } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useState } from "react";
import { finishTextEditing, renameProject } from "@/editor/actions";
import { hasUnsavedChanges, redoChange, undoChange } from "@/editor/documentStore";
import { editorStore, present, setView } from "@/editor/editorStore";
import { goHome, openWithDialog, saveProject } from "@/editor/project";
import { updateSettings } from "@/editor/settings";
import { platform } from "@/platform";
import { useDocumentState, useEditor, useSettings, useT } from "../hooks";
import { Logo } from "../Logo";
import { Button, IconButton } from "../primitives/Button";
import { Segmented } from "../primitives/Fields";
import { menuContent, menuItem, menuSeparator, menuShortcut } from "../primitives/menu";

function AppMenu() {
  const t = useT();
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button className="gap-1.5 pr-2 pl-2.5" aria-label={t("menu")}>
          <Logo className="w-7" />
          <ChevronDown className="!size-3.5 text-ink-soft" aria-hidden />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="start" sideOffset={6} className={menuContent}>
          <DropdownMenu.Item className={menuItem} onSelect={() => void goHome()}><Home aria-hidden />{t("home")}</DropdownMenu.Item>
          {platform.hasFiles && (
            <>
              <DropdownMenu.Separator className={menuSeparator} />
              <DropdownMenu.Item className={menuItem} onSelect={() => void openWithDialog()}>
                <FolderOpen aria-hidden />{t("openFile")}<span className={menuShortcut}>Ctrl+O</span>
              </DropdownMenu.Item>
              <DropdownMenu.Item className={menuItem} onSelect={() => void saveProject()}>
                <Save aria-hidden />{t("save")}<span className={menuShortcut}>Ctrl+S</span>
              </DropdownMenu.Item>
              <DropdownMenu.Item className={menuItem} onSelect={() => void saveProject(true)}>
                <SaveAll aria-hidden />{t("saveAs")}<span className={menuShortcut}>Ctrl+Shift+S</span>
              </DropdownMenu.Item>
            </>
          )}
          <DropdownMenu.Separator className={menuSeparator} />
          <DropdownMenu.Item className={menuItem} onSelect={() => editorStore.setState({ exportOpen: true })}>
            <FileOutput aria-hidden />{t("exportMenu")}<span className={menuShortcut}>Ctrl+E</span>
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

function PresentButton() {
  const t = useT();
  const presenterView = useSettings((s) => s.presenterView);
  const start = (slideId: string | null) => {
    finishTextEditing();
    present(slideId);
  };
  return (
    <div className="mx-1.5 flex">
      <Button variant="soft" className="rounded-r-none pr-2.5" title="F5" onClick={() => start(null)}><Play aria-hidden />{t("present")}</Button>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <Button variant="soft" className="w-8 rounded-l-none border-l border-line px-0" aria-label={t("presentOptions")}><ChevronDown className="!size-3.5" aria-hidden /></Button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content align="end" sideOffset={6} className={menuContent}>
            <DropdownMenu.Item className={menuItem} onSelect={() => start(null)}><Play aria-hidden />{t("presentFromStart")}<span className={menuShortcut}>F5</span></DropdownMenu.Item>
            <DropdownMenu.Item className={menuItem} onSelect={() => start(editorStore.getState().slideId)}><SkipForward aria-hidden />{t("presentFromHere")}<span className={menuShortcut}>Shift+F5</span></DropdownMenu.Item>
            <DropdownMenu.Separator className={menuSeparator} />
            <DropdownMenu.CheckboxItem className={menuItem} checked={presenterView} onCheckedChange={(on) => updateSettings({ presenterView: on })} onSelect={(e) => e.preventDefault()}>
              <span className="grid size-4 place-items-center"><DropdownMenu.ItemIndicator><Check aria-hidden /></DropdownMenu.ItemIndicator></span>{t("presenterUse")}
            </DropdownMenu.CheckboxItem>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </div>
  );
}

function ProjectName() {
  const t = useT();
  const title = useDocumentState((s) => s.history?.present.title ?? "");
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? title;
  return (
    // The hidden copy gives the field the width of its text.
    <span className="inline-grid max-w-80 items-center rounded-control transition-colors hover:bg-hover">
      <span className="invisible col-start-1 row-start-1 truncate px-2.5 font-semibold whitespace-pre">{shown || " "}</span>
      <input
        aria-label={t("projectName")}
        className="col-start-1 row-start-1 h-8 w-full min-w-0 bg-transparent px-2.5 font-semibold text-ellipsis outline-none select-text focus:rounded-control focus:bg-canvas focus:ring-2 focus:ring-selection"
        value={shown}
        maxLength={200}
        size={1}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (draft !== null) renameProject(draft);
          setDraft(null);
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") setDraft(null);
        }}
      />
    </span>
  );
}

function SaveState() {
  const t = useT();
  const unsaved = useDocumentState(hasUnsavedChanges);
  const saving = useDocumentState((s) => s.saving);
  const stored = useDocumentState((s) => s.path !== null);
  if (!platform.hasFiles || (!unsaved && !saving && !stored)) return null;
  return (
    <span role="status" className="flex items-center gap-1.5 text-xs text-ink-soft">
      <span className={`size-1.5 rounded-full ${unsaved ? "bg-pink-accent" : "bg-selection"}`} />
      {t(saving ? "saving" : unsaved ? "unsaved" : "saved")}
    </span>
  );
}

export function TopBar({ onOpenSettings }: { onOpenSettings: () => void }) {
  const t = useT();
  const undoLabel = useDocumentState((s) => s.history?.past.at(-1)?.label);
  const redoLabel = useDocumentState((s) => s.history?.future[0]?.label);
  const { leftOpen, rightOpen, notesOpen, timelineOpen } = useSettings((s) => s);
  const view = useEditor((s) => s.view);
  const describe = (action: string, label: string | undefined) => (label ? `${action}: ${t(label as Parameters<typeof t>[0])}` : action);
  return (
    <header className="flex h-13 shrink-0 items-center gap-1.5">
      <AppMenu />
      <ProjectName />
      <SaveState />
      <div className="ml-auto flex items-center gap-0.5">
        <div className="mr-2 flex">
          <Segmented label={t("view")} value={view} onChange={setView} options={[{ value: "slide", label: t("slide") }, { value: "flow", label: t("flow") }]} />
        </div>
        <IconButton icon={Undo2} label={describe(t("undo"), undoLabel)} shortcut="Ctrl+Z" disabled={!undoLabel} onClick={undoChange} />
        <IconButton icon={Redo2} label={describe(t("redo"), redoLabel)} shortcut="Ctrl+Shift+Z" disabled={!redoLabel} onClick={redoChange} />
        <span className="mx-1.5 h-5 w-px bg-line" />
        <IconButton icon={PanelLeft} active={leftOpen} label={`${t("slides")}: ${t(leftOpen ? "hidePanel" : "showPanel")}`} onClick={() => updateSettings({ leftOpen: !leftOpen })} />
        {view === "slide" && <IconButton icon={PanelBottom} active={notesOpen && !timelineOpen} label={`${t("notes")}: ${t(notesOpen && !timelineOpen ? "hidePanel" : "showPanel")}`} onClick={() => updateSettings({ notesOpen: !notesOpen || timelineOpen, timelineOpen: false })} />}
        <IconButton icon={PanelRight} active={rightOpen} label={`${t("design")}: ${t(rightOpen ? "hidePanel" : "showPanel")}`} onClick={() => updateSettings({ rightOpen: !rightOpen })} />
        <PresentButton />
        <IconButton icon={Settings} label={t("settings")} onClick={onOpenSettings} />
        {platform.hasFiles && (
          <Button variant="primary" className="ml-1.5" onClick={() => void saveProject()}>
            {t("save")}
          </Button>
        )}
      </div>
    </header>
  );
}
