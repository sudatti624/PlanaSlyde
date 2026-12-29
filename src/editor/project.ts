import { createDocument } from "@/engine/factory";
import type { PlanaDocument } from "@/engine/model";
import { isMediaAsset } from "@/engine/media";
import { NewerSchemaError } from "@/engine/migrations";
import { OfficeFormatError } from "@/engine/pptx/package";
import { LOSSES } from "@/engine/pptx/read";
import { deserializeDocument, DocumentFormatError, mediaPaths, serializeDocument } from "@/engine/serialize";
import { textsOf } from "@/engine/table";
import type { MessageKey } from "@/i18n/messages";
import { platform, PlatformError, type Presentation, type ProjectVersion, type StoredProject } from "@/platform";
import { loadFonts } from "@/renderer/text";
import { finishTextEditing, fitText } from "./actions";
import { assetBytes, registerAsset, registerMedia } from "./assets";
import { closeDocument, documentStore, hasUnsavedChanges, loadDocument } from "./documentStore";
import { editorStore, notify } from "./editorStore";
import { warnAboutMissingFonts } from "./fonts";
import { importPresentation } from "./pptx";
import { dropRecoveryCopy, storeRecoveryCopy } from "./recovery";
import { t } from "./settings";
import { applyTemplate, type TemplateId } from "./templates";
import { coverThumbnail } from "./thumbnails";

const errorKey = (e: unknown): MessageKey => {
  console.error(e);
  if (e instanceof NewerSchemaError) return "err.newer-version";
  if (e instanceof DocumentFormatError) return "err.invalid-file";
  return e instanceof PlatformError ? `err.${e.code}` : "err.unknown";
};

const textNodes = (doc: PlanaDocument) => Object.values(doc.slides).flatMap((s) => textsOf(s.nodes));

function show(doc: PlanaDocument, path: string | null): void {
  loadDocument(doc, path);
  // Notices belong to the project before.
  editorStore.setState({ notices: [], screen: "editor", view: "slide", edgeId: null, flowSelection: [], presenting: null, slideId: doc.slideOrder[0] ?? null, selection: [], tool: "select", editing: null });
}

export async function newProject(size: { width: number; height: number }, template: TemplateId): Promise<void> {
  if (!(await mayDiscard())) return;
  const doc = applyTemplate(createDocument(t("untitled"), `${t("slide")} 1`, size), template);
  await loadFonts(textNodes(doc));
  const slides = Object.fromEntries(Object.entries(doc.slides).map(([id, s]) => [id, { ...s, nodes: s.nodes.map(fitText) }]));
  show({ ...doc, slides }, null);
}

async function openFiles(read: () => Promise<StoredProject>, path: string | null): Promise<boolean> {
  try {
    const { files, media } = await read();
    const { doc, assets } = deserializeDocument(files, media);
    for (const info of Object.values(doc.assets)) {
      const bytes = assets.get(info.id);
      if (isMediaAsset(info)) registerMedia(info);
      else if (bytes) registerAsset(info, bytes);
    }
    await loadFonts(textNodes(doc));
    show(doc, path);
    void warnAboutMissingFonts(doc);
    return true;
  } catch (e) {
    notify("errOpen", errorKey(e));
    return false;
  }
}

const PRESENTATION = /\.(pptx|ppsx|potx)$/i;
export const isOpenable = (name: string) => /\.plana$/i.test(name) || PRESENTATION.test(name);

/** The result is a new project. The PowerPoint file is never changed. */
async function openPresentation(read: () => Promise<Presentation>, name: string): Promise<void> {
  try {
    const { doc, losses } = await importPresentation(await read(), name.replace(PRESENTATION, ""));
    show(doc, null);
    documentStore.setState({ saved: null });
    if (losses.size > 0) {
      const names = LOSSES.flatMap((l) => (losses.has(l) ? `${t(`loss.${l}`)} (${losses.get(l)})` : [])).join(", ");
      notify("pptxImported", "pptxLosses", { names });
    }
    void warnAboutMissingFonts(doc);
  } catch (e) {
    notify("errOpen", e instanceof OfficeFormatError || (e instanceof PlatformError && e.code === "invalid-file") ? "err.not-presentation" : errorKey(e));
  }
}

export async function restoreRecovery(): Promise<void> {
  const { recovery } = editorStore.getState();
  editorStore.setState({ recovery: null });
  if (!recovery || !(await mayDiscard())) return;
  if (!(await openFiles(() => platform.readRecovery(recovery.id), recovery.path))) return;
  documentStore.setState({ saved: null });
  // The old copy goes only after this session has its own.
  if (await storeRecoveryCopy()) await platform.discardRecovery(recovery.id).catch(console.warn);
}

export function discardRecovery(forever: boolean): void {
  const { recovery } = editorStore.getState();
  editorStore.setState({ recovery: null });
  if (recovery && forever) platform.discardRecovery(recovery.id).catch(console.warn);
}

export async function openPath(path: string): Promise<void> {
  if (!(await mayDiscard())) return;
  if (PRESENTATION.test(path)) await openPresentation(() => platform.readPresentation(path), path.replace(/^.*[\\/]/, ""));
  else await openFiles(() => platform.readProject(path), path);
}

export async function openWithDialog(): Promise<void> {
  if (!platform.hasFiles) return;
  try {
    const path = await platform.pickProject();
    if (path) await openPath(path);
  } catch (e) {
    notify("errOpen", errorKey(e));
  }
}

/** Dropped files carry no path, so the project opens as an unsaved copy. */
export async function openDropped(file: File): Promise<void> {
  if (!platform.hasFiles || !(await mayDiscard())) return;
  if (PRESENTATION.test(file.name)) await openPresentation(async () => platform.parsePresentation(new Uint8Array(await file.arrayBuffer())), file.name);
  else await openFiles(async () => platform.parseProject(new Uint8Array(await file.arrayBuffer())), null);
}

/** Returns true when the project is on disk. */
export async function saveProject(saveAs = false): Promise<boolean> {
  finishTextEditing();
  const { history, saving } = documentStore.getState();
  if (!platform.hasFiles || !history || saving) return false;
  const doc = history.present;
  documentStore.setState({ saving: true });
  try {
    const path = (saveAs ? null : documentStore.getState().path) ?? (await platform.pickSavePath(doc.title));
    if (!path) return false;
    await platform.writeProject(path, { files: serializeDocument(doc, assetBytes, await coverThumbnail(doc)), media: new Set(mediaPaths(doc)) });
    // Changes made while writing stay marked as unsaved.
    documentStore.setState({ saved: doc, path });
    return true;
  } catch (e) {
    notify("errSave", errorKey(e));
    return false;
  } finally {
    documentStore.setState({ saving: false });
  }
}

export async function listVersions(): Promise<readonly ProjectVersion[]> {
  const { path } = documentStore.getState();
  if (!path) return [];
  return platform.versions.list(path).catch((e: unknown) => {
    notify("versions", errorKey(e));
    return [];
  });
}

/** Opens it as a copy without a place, so that saving cannot replace the newer file by accident. */
export async function openVersion(id: number): Promise<void> {
  const { path } = documentStore.getState();
  if (!path || !(await mayDiscard())) return;
  if (await openFiles(() => platform.versions.read(path, id), null)) documentStore.setState({ saved: null });
}

/** Saves, and keeps that state as a version. */
export async function keepVersion(): Promise<void> {
  if (hasUnsavedChanges(documentStore.getState()) && !(await saveProject())) return;
  const { path } = documentStore.getState();
  if (path) await platform.versions.keep(path).catch((e: unknown) => notify("versions", errorKey(e)));
}

export async function clearVersions(): Promise<void> {
  const { path } = documentStore.getState();
  if (path) await platform.versions.clear(path).catch((e: unknown) => notify("versions", errorKey(e)));
}

/** Asks what to do with unsaved changes. Returns false to stay in the project. */
export async function mayDiscard(): Promise<boolean> {
  if (!(await askAboutChanges())) return false;
  // Finished before the window closes, so that nothing is offered for recovery later.
  await dropRecoveryCopy();
  return true;
}

async function askAboutChanges(): Promise<boolean> {
  finishTextEditing();
  if (!hasUnsavedChanges(documentStore.getState())) return true;
  if (editorStore.getState().confirm) return false;
  const answer = await new Promise<"save" | "discard" | "cancel">((resolve) => editorStore.setState({ confirm: resolve }));
  editorStore.setState({ confirm: null });
  return answer === "save" ? saveProject() : answer === "discard";
}

export async function goHome(): Promise<void> {
  if (!(await mayDiscard())) return;
  editorStore.setState({ screen: "home", slideId: null, selection: [], editing: null });
  closeDocument();
}
