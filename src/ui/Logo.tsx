import { cn } from "./primitives/cn";

export const Logo = ({ className }: { className?: string }) => <img src="/icon.png" alt="" draggable={false} className={cn("aspect-square", className)} />;
