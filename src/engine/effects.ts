import type { SceneNode, Shadow } from "./model";

export const SHADOW_PRESETS = ["soft", "float", "hard", "glow"] as const;
export type ShadowPreset = (typeof SHADOW_PRESETS)[number];

const OBJECT: Record<ShadowPreset, Shadow> = {
  soft: { color: "#202020", opacity: 0.25, x: 0, y: 8, blur: 24 },
  float: { color: "#202020", opacity: 0.35, x: 0, y: 28, blur: 64 },
  hard: { color: "#202020", opacity: 1, x: 14, y: 14, blur: 0 },
  glow: { color: "#8068F5", opacity: 0.9, x: 0, y: 0, blur: 48 },
};
/** For letters, as parts of the font size. Thin strokes need a denser shadow. */
const LETTERS: Record<ShadowPreset, Shadow> = {
  soft: { color: "#202020", opacity: 0.45, x: 0, y: 0.04, blur: 0.1 },
  float: { color: "#202020", opacity: 0.5, x: 0, y: 0.12, blur: 0.2 },
  hard: { color: "#202020", opacity: 0.35, x: 0.05, y: 0.05, blur: 0 },
  glow: { color: "#8068F5", opacity: 1, x: 0, y: 0, blur: 0.3 },
};

export function presetShadow(node: SceneNode, preset: ShadowPreset): Shadow {
  if (node.type !== "text" || node.style.background) return OBJECT[preset];
  const { fontSize } = node.style;
  const s = LETTERS[preset];
  const scaled = (v: number) => Math.min(200, Math.round(v * fontSize));
  return { ...s, x: scaled(s.x), y: scaled(s.y), blur: scaled(s.blur) };
}

export function shadowPresetOf(node: SceneNode): ShadowPreset | null {
  const { shadow } = node;
  if (!shadow) return null;
  return SHADOW_PRESETS.find((p) => {
    const s = presetShadow(node, p);
    return s.x === shadow.x && s.y === shadow.y && s.blur === shadow.blur && s.opacity === shadow.opacity;
  }) ?? null;
}
