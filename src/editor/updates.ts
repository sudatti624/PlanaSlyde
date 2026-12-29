/** Newer versions of the app. Nothing is sent or asked for unless the user wants it. */
import { createStore } from "zustand/vanilla";
import { platform, type FoundUpdate } from "@/platform";
import { editorStore, notify } from "./editorStore";
import { goHome } from "./project";
import { settingsStore } from "./settings";

export type UpdateState =
  | { type: "unknown" | "checking" | "current" | "failed" }
  | { type: "found"; update: FoundUpdate }
  | { type: "installing"; part: number };

export const updateStore = createStore<{ supported: boolean; state: UpdateState }>()(() => ({ supported: false, state: { type: "unknown" } }));
const set = (state: UpdateState) => updateStore.setState({ state });
const busy = () => ["checking", "installing"].includes(updateStore.getState().state.type);

export async function checkForUpdate(): Promise<void> {
  if (!platform.updates || busy()) return;
  set({ type: "checking" });
  try {
    const update = await platform.updates.find();
    set(update ? { type: "found", update } : { type: "current" });
  } catch (e) {
    console.warn(e);
    set({ type: "failed" });
  }
}

/** The app ends and the new version starts. Unsaved work is asked about first. */
export async function installUpdate(): Promise<void> {
  if (!platform.updates || busy()) return;
  await goHome();
  if (editorStore.getState().screen !== "home") return;
  set({ type: "installing", part: 0 });
  try {
    await platform.updates.install((part) => set({ type: "installing", part }));
  } catch (e) {
    console.warn(e);
    set({ type: "failed" });
  }
}

export async function startUpdates(): Promise<void> {
  if (!(await platform.updates?.supported())) return;
  updateStore.setState({ supported: true });
  if (!settingsStore.getState().checkUpdates) return;
  await checkForUpdate();
  const { state } = updateStore.getState();
  if (state.type === "found") notify("updateNotice", "updateNoticeHint", { version: state.update.version });
}
