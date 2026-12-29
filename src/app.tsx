import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { documentStore, hasUnsavedChanges } from "./editor/documentStore";
import { startLive } from "./editor/live";
import { startMcp } from "./editor/mcp/session";
import { startUpdates } from "./editor/updates";
import { mayDiscard, openPath } from "./editor/project";
import { startRecovery } from "./editor/recovery";
import { platform } from "./platform";
import { App } from "./ui/App";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root");
createRoot(root).render(<StrictMode><App /></StrictMode>);

// Dropping a file outside of a drop zone must not navigate away from the app.
for (const type of ["dragover", "drop"] as const) window.addEventListener(type, (e) => e.preventDefault());

platform.onCloseRequested(mayDiscard, () => hasUnsavedChanges(documentStore.getState()));
void platform.launchFile().then((path) => (path ? openPath(path) : undefined)).then(startRecovery);
startMcp();
startLive();
void startUpdates().catch(console.warn);
