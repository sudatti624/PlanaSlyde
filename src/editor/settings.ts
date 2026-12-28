import { createStore } from "zustand/vanilla";
import { persist } from "zustand/middleware";
import { translate, type Language, type MessageKey } from "@/i18n/messages";

export type Theme = "system" | "light" | "dark";
export type LeftTab = "slides" | "layers";
export type RightTab = "design" | "layout" | "motion";

export interface Settings {
  theme: Theme;
  effects: boolean;
  language: Language;
  leftOpen: boolean;
  rightOpen: boolean;
  leftWidth: number;
  rightWidth: number;
  leftTab: LeftTab;
  rightTab: RightTab;
  timelineOpen: boolean;
  /** Whether the advanced sections are expanded. */
  advanced: boolean;
}

export const PANEL_WIDTH = { min: 208, max: 420 } as const;

export const settingsStore = createStore<Settings>()(
  persist(
    (): Settings => ({
      theme: "system",
      effects: true,
      language: globalThis.navigator?.language.startsWith("ja") ? "ja" : "en",
      leftOpen: true,
      rightOpen: true,
      leftWidth: 232,
      rightWidth: 272,
      leftTab: "slides",
      rightTab: "design",
      timelineOpen: false,
      advanced: false,
    }),
    { name: "planaslyde.settings", version: 1 },
  ),
);

export const updateSettings = (patch: Partial<Settings>) => settingsStore.setState(patch);
/** For code outside of React. Components use the `useT` hook. */
export const t = (key: MessageKey, values?: Record<string, string | number>) => translate(settingsStore.getState().language, key, values);
