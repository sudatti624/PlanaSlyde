import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { settingsStore, t } from "./editor/settings";
import { PresenterView } from "./ui/present/PresenterView";

export function startPresenter(id: string): void {
  const root = document.getElementById("root");
  if (!root) throw new Error("Missing #root");
  // Dark, so that it does not light up the room.
  document.documentElement.classList.add("dark", "no-effects");
  document.documentElement.lang = settingsStore.getState().language;
  document.title = t("presenterView");
  createRoot(root).render(<StrictMode><PresenterView id={id} /></StrictMode>);
}
