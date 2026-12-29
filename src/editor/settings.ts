import { createStore } from "zustand/vanilla";
import { persist } from "zustand/middleware";
import type { Animation } from "@/engine/model";
import { translate, type Language, type MessageKey } from "@/i18n/messages";

export type MotionPreset = Omit<Animation, "nodeId" | "trigger"> & { name: string };
export type Theme = "system" | "light" | "dark";
export type LeftTab = "slides" | "layers" | "components";
export type RightTab = "format" | "motion";

export interface Settings {
  theme: Theme;
  effects: boolean;
  language: Language;
  leftOpen: boolean;
  rightOpen: boolean;
  /** The connections, in the flow. */
  flowOpen: boolean;
  leftWidth: number;
  rightWidth: number;
  leftTab: LeftTab;
  rightTab: RightTab;
  timelineOpen: boolean;
  /** The user's own. They are kept with the app, not with the presentation. */
  motionPresets: MotionPreset[];
  /** Only what differs from the usual keys. Null: no key. */
  shortcuts: Record<string, string | null>;
  /** Shares its place with the timeline, which goes first. */
  notesOpen: boolean;
  /** Opens the window for the presenter with every presentation. */
  presenterView: boolean;
  /** For OBS: only the objects, without backgrounds. */
  liveTransparent: boolean;
  liveSound: boolean;
  /** Presents in the window while other programs show the slides. */
  liveWindow: boolean;
  /** Asks GitHub for a newer version at every start. */
  checkUpdates: boolean;
  /** Whether the advanced sections are expanded. */
  advanced: boolean;
}

export const PANEL_WIDTH = { left: { min: 176, max: 420 }, right: { min: 264, max: 420 } } as const;

export const settingsStore = createStore<Settings>()(
  persist(
    (): Settings => ({
      theme: "system",
      effects: true,
      language: globalThis.navigator?.language.startsWith("ja") ? "ja" : "en",
      leftOpen: true,
      rightOpen: false,
      flowOpen: true,
      leftWidth: 208,
      rightWidth: 280,
      leftTab: "slides",
      rightTab: "format",
      timelineOpen: false,
      motionPresets: [],
      shortcuts: {},
      notesOpen: false,
      presenterView: false,
      liveTransparent: false,
      liveSound: false,
      liveWindow: false,
      checkUpdates: false,
      advanced: false,
    }),
    { name: "planaslyde.settings", version: 2, migrate: (old) => ({ ...(old as Settings), leftWidth: 208, rightWidth: 280, rightOpen: false, flowOpen: true, rightTab: "format" }) },
  ),
);

export const updateSettings = (patch: Partial<Settings>) => settingsStore.setState(patch);
/** For code outside of React. Components use the `useT` hook. */
export const t = (key: MessageKey, values?: Record<string, string | number>) => translate(settingsStore.getState().language, key, values);
