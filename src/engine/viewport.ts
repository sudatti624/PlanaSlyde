import { clamp, type Point, type Rect } from "./geometry";

/** screen = world * zoom + offset, in CSS pixels. */
export interface Viewport { x: number; y: number; zoom: number }

export const ZOOM = { min: 0.002, max: 16 } as const;

export const toWorld = (p: Point, v: Viewport): Point => ({ x: (p.x - v.x) / v.zoom, y: (p.y - v.y) / v.zoom });
export const toScreen = (p: Point, v: Viewport): Point => ({ x: p.x * v.zoom + v.x, y: p.y * v.zoom + v.y });

/** Zooms while keeping the world point under `anchor` in place. */
export function zoomAt(v: Viewport, zoom: number, anchor: Point): Viewport {
  const next = clamp(zoom, ZOOM.min, ZOOM.max);
  const w = toWorld(anchor, v);
  return { zoom: next, x: anchor.x - w.x * next, y: anchor.y - w.y * next };
}

export interface Insets { top: number; right: number; bottom: number; left: number }

/** Centres a rectangle in the part of the screen not covered by floating panels. */
export function fitRect(rect: Rect, screen: { width: number; height: number }, insets: Insets): Viewport {
  const w = Math.max(1, screen.width - insets.left - insets.right);
  const h = Math.max(1, screen.height - insets.top - insets.bottom);
  const zoom = clamp(Math.min(w / rect.width, h / rect.height), ZOOM.min, ZOOM.max);
  return {
    zoom,
    x: insets.left + w / 2 - (rect.x + rect.width / 2) * zoom,
    y: insets.top + h / 2 - (rect.y + rect.height / 2) * zoom,
  };
}
