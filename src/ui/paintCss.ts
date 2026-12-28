import type { Paint } from "@/engine/model";

/** CSS preview of a paint, for swatches. CSS angles start at the top, ours at the right. */
export const paintCss = (paint: Paint): string =>
  paint.type === "solid" ? paint.color : `linear-gradient(${paint.angle + 90}deg, ${paint.stops.map((s) => `${s.color} ${s.offset * 100}%`).join(", ")})`;
