/** A picture of the whole flow, with the slides in their places and the ways between them. */
import { unionBounds } from "@/engine/geometry";
import { composeSlide } from "@/engine/masters";
import type { PlanaDocument } from "@/engine/model";
import { renderThumbnail } from "./thumbnails";

/** Smaller ones could not be recognised anyway. */
const MIN_SLIDE = 24;
const INK = "#3A3450";
const WAY = { usual: "#6D54E8", other: "#EB4F88" };

export async function flowImage(doc: PlanaDocument, width: number, type: "image/png" | "image/webp"): Promise<string | null> {
  const size = doc.slideSize;
  const places = doc.slideOrder.flatMap((id) => {
    const at = doc.flow.positions[id];
    return at ? [{ id, x: at.x, y: at.y, ...size }] : [];
  });
  const bounds = unionBounds(places);
  if (!bounds) return null;
  const margin = size.width * 0.12;
  const total = { width: bounds.width + margin * 2, height: bounds.height + margin * 2 };
  const scale = Math.min(width / total.width, width / total.height);
  const canvas = Object.assign(document.createElement("canvas"), { width: Math.ceil(total.width * scale), height: Math.ceil(total.height * scale) });
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = doc.flow.background;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const boxes = new Map(places.map((p) => [p.id, { x: (p.x - bounds.x + margin) * scale, y: (p.y - bounds.y + margin) * scale, width: size.width * scale, height: size.height * scale }]));

  for (const [i, { id }] of places.entries()) {
    const box = boxes.get(id);
    const slide = doc.slides[id];
    if (!box || !slide) continue;
    const picture = box.width >= MIN_SLIDE ? await renderThumbnail(composeSlide(doc, slide), doc, Math.ceil(box.width)) : null;
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(box.x, box.y, box.width, box.height);
    if (picture) ctx.drawImage(picture, box.x, box.y, box.width, box.height);
    ctx.strokeStyle = INK;
    ctx.lineWidth = id === doc.flow.startSlideId ? 3 : 1;
    ctx.strokeRect(box.x, box.y, box.width, box.height);
    const font = Math.min(16, margin * scale * 0.8);
    if (font < 6) continue;
    ctx.fillStyle = INK;
    ctx.font = `${font}px "Noto Sans JP Variable", sans-serif`;
    ctx.fillText(`${i + 1}. ${slide.name}`, box.x, box.y - font * 0.35, box.width);
  }

  // On top, so that no way is hidden by a slide.
  for (const edge of doc.flow.edges) {
    const [a, b] = [boxes.get(edge.from), boxes.get(edge.to)];
    if (!a || !b) continue;
    const from = { x: a.x + a.width / 2, y: a.y + a.height / 2 };
    const to = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    const [dx, dy] = [to.x - from.x, to.y - from.y];
    const length = Math.hypot(dx, dy);
    if (length < 1) continue;
    // From border to border.
    const cut = Math.min(0.5, Math.min(Math.abs(dx) > 0 ? a.width / 2 / Math.abs(dx) : 1, Math.abs(dy) > 0 ? a.height / 2 / Math.abs(dy) : 1));
    const [x1, y1, x2, y2] = [from.x + dx * cut, from.y + dy * cut, to.x - dx * cut, to.y - dy * cut];
    ctx.strokeStyle = ctx.fillStyle = edge.isDefault ? WAY.usual : WAY.other;
    ctx.lineWidth = 2;
    ctx.setLineDash(edge.isDefault ? [] : [6, 4]);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.setLineDash([]);
    const [ux, uy] = [dx / length, dy / length];
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - ux * 10 - uy * 5, y2 - uy * 10 + ux * 5);
    ctx.lineTo(x2 - ux * 10 + uy * 5, y2 - uy * 10 - ux * 5);
    ctx.fill();
  }
  return canvas.toDataURL(type, 0.9).split(",")[1] ?? null;
}
