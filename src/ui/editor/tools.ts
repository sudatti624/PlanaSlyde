import { Circle, Diamond, Minus, Square, Star, Triangle, type LucideIcon } from "lucide-react";
import type { ShapeKind } from "@/engine/model";
import type { MessageKey } from "@/i18n/messages";

export const SHAPE_TOOLS: Record<ShapeKind, { icon: LucideIcon; label: MessageKey }> = {
  rectangle: { icon: Square, label: "rectangle" },
  ellipse: { icon: Circle, label: "ellipse" },
  triangle: { icon: Triangle, label: "triangle" },
  diamond: { icon: Diamond, label: "diamond" },
  star: { icon: Star, label: "star" },
  line: { icon: Minus, label: "line" },
};
