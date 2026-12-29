/** Keeps a copy of unsaved work, so that a crash or power failure loses only seconds. */
import type { PlanaDocument } from "@/engine/model";
import { mediaPaths, serializeDocument } from "@/engine/serialize";
import { platform } from "@/platform";
import { assetBytes } from "./assets";
import { documentStore, hasUnsavedChanges } from "./documentStore";
import { editorStore } from "./editorStore";

const DELAY = 3000;

let timer: ReturnType<typeof setTimeout> | null = null;
let stored: PlanaDocument | null = null;
let queue = Promise.resolve();

/** Failures are logged only: the user can still save normally. */
const enqueue = (task: () => Promise<void>) => {
  queue = queue.then(task).catch((e: unknown) => console.warn("Recovery copy failed", e));
  return queue;
};

/** Returns whether the current state has a copy. */
export async function storeRecoveryCopy(): Promise<boolean> {
  if (timer) clearTimeout(timer);
  timer = null;
  await enqueue(async () => {
    const state = documentStore.getState();
    const doc = state.history?.present;
    if (!doc || doc === stored || !hasUnsavedChanges(state)) return;
    await platform.storeRecovery(state.path, { files: serializeDocument(doc, assetBytes), media: new Set(mediaPaths(doc)) });
    stored = doc;
  });
  return stored !== null && stored === documentStore.getState().history?.present;
}

/** Removes the copy after the user has saved or knowingly given up the changes. */
export async function dropRecoveryCopy(): Promise<void> {
  if (timer) clearTimeout(timer);
  timer = null;
  await enqueue(async () => {
    if (!stored) return;
    stored = null;
    await platform.clearRecovery();
  });
}

function onChange(): void {
  const state = documentStore.getState();
  if (hasUnsavedChanges(state)) {
    if (state.history?.present !== stored) timer ??= setTimeout(() => void storeRecoveryCopy(), DELAY);
    return;
  }
  if (timer) clearTimeout(timer);
  timer = null;
  if (stored) void enqueue(async () => {
    // Unsaved changes may have been made again while this was waiting.
    if (hasUnsavedChanges(documentStore.getState())) return;
    stored = null;
    await platform.clearRecovery();
  });
}

export async function startRecovery(): Promise<void> {
  if (!platform.hasFiles) return;
  documentStore.subscribe(onChange);
  try {
    editorStore.setState({ recovery: await platform.findRecovery() });
  } catch (e) {
    console.warn("Looking for recovery copies failed", e);
  }
}
