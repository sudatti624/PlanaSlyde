import { Circle, Diamond, Hand, Minus, MousePointer2, Square, Star, Triangle, Type, type LucideIcon } from "lucide-react";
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

export const BASIC_TOOLS = [
  { tool: "select", icon: MousePointer2, label: "toolSelect" },
  { tool: "hand", icon: Hand, label: "toolHand" },
  { tool: "text", icon: Type, label: "toolText" },
] as const;
