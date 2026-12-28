import { missingFonts } from "@/engine/fonts";
import type { PlanaDocument } from "@/engine/model";
import { platform } from "@/platform";
import { notify } from "./editorStore";

let installed: Promise<string[]> | null = null;

/** Asked once. The web view, too, learns about new fonts only when the app starts. */
export const installedFonts = (): Promise<string[]> =>
  (installed ??= platform.listFonts().catch((e: unknown) => {
    console.warn(e);
    installed = null;
    return [];
  }));

/** Without the font, lines can break at other places than intended. */
export async function warnAboutMissingFonts(doc: PlanaDocument): Promise<void> {
  const fonts = await installedFonts();
  const missing = fonts.length > 0 ? missingFonts(doc, fonts) : [];
  if (missing.length > 0) notify("fontsMissing", "fontsMissingDetail", { names: missing.slice(0, 5).join(", ") + (missing.length > 5 ? " …" : "") });
}
