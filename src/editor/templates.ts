import { createShape, createText, solid } from "@/engine/factory";
import type { Paint, PlanaDocument, SceneNode } from "@/engine/model";
import { t } from "./settings";

export type TemplateId = "blank" | "pastel" | "mono";

export const TEMPLATE_BACKGROUNDS: Record<TemplateId, Paint> = {
  blank: solid("#FFFFFF"),
  pastel: { type: "linear", angle: 35, opacity: 1, stops: [{ offset: 0, color: "#DDD2FA" }, { offset: 0.55, color: "#BCEBFA" }, { offset: 1, color: "#E7BCF7" }] },
  mono: solid("#202020"),
};

/** Fills the first slide. Everything stays an ordinary, editable object. */
export function applyTemplate(doc: PlanaDocument, id: TemplateId): PlanaDocument {
  const first = doc.slideOrder[0];
  const slide = first ? doc.slides[first] : undefined;
  if (!slide || id === "blank") return doc;
  const { width: w, height: h } = doc.slideSize;
  const unit = Math.min(w, h) / 1080;
  const nodes: SceneNode[] = [];
  const title = (color: string, y: number) => {
    nodes.push(
      createText(t("styleTitle"), t("styleTitle"), { x: w * 0.1, y, width: w * 0.8, height: 0 }, { fontSize: 128 * unit, fontWeight: 700, lineHeight: 1.2, color }),
      createText(t("styleBody"), t("styleBody"), { x: w * 0.1, y: y + 190 * unit, width: w * 0.6, height: 0 }, { fontSize: 40 * unit, color }),
    );
  };
  if (id === "pastel") {
    const circle = createShape(t("ellipse"), "ellipse", { x: w - 620 * unit, y: -180 * unit, width: 760 * unit, height: 760 * unit });
    nodes.push({ ...circle, fill: solid("#FFFFFF", 0.45) });
    title("#202020", h * 0.5);
  } else {
    const bar = createShape(t("rectangle"), "rectangle", { x: w * 0.1, y: h * 0.4, width: 120 * unit, height: 14 * unit });
    nodes.push({ ...bar, fill: solid("#FFDE45"), cornerRadii: [7, 7, 7, 7] });
    title("#FFFFFF", h * 0.46);
  }
  return { ...doc, slides: { ...doc.slides, [slide.id]: { ...slide, background: TEMPLATE_BACKGROUNDS[id], nodes } } };
}
