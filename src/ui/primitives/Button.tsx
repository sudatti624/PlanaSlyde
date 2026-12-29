import { cva, type VariantProps } from "class-variance-authority";
import type { LucideIcon } from "lucide-react";
import type { ComponentProps } from "react";
import { cn } from "./cn";
import { Tip } from "./Tip";

const styles = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-control font-medium whitespace-nowrap transition-[background-color,color,transform,box-shadow] duration-150 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-35 [&_svg]:size-[17px] [&_svg]:stroke-[1.75]",
  {
    variants: {
      variant: {
        ghost: "text-ink hover:bg-hover data-[state=open]:bg-active data-[active=true]:bg-active data-[active=true]:text-accent-ink",
        soft: "bg-field text-ink hover:bg-hover",
        primary: "bg-ink text-canvas hover:shadow-float",
        danger: "text-danger hover:bg-danger/10",
      },
      size: { md: "h-9 px-3.5", icon: "size-9", small: "size-8 rounded-lg [&_svg]:size-4" },
    },
    defaultVariants: { variant: "ghost", size: "md" },
  },
);

type ButtonProps = ComponentProps<"button"> & VariantProps<typeof styles>;

export const Button = ({ className, variant, size, ...props }: ButtonProps) => (
  <button type="button" className={cn(styles({ variant, size }), className)} {...props} />
);

interface IconButtonProps extends ButtonProps {
  icon: LucideIcon;
  label: string;
  /** Its key is shown next to the name. */
  command?: string | undefined;
  active?: boolean;
  side?: "top" | "bottom" | "left" | "right";
}

export const IconButton = ({ icon: Icon, label, command, active, side, size = "icon", ...props }: IconButtonProps) => (
  <Tip label={label} command={command} side={side}>
    <Button size={size} aria-label={label} aria-pressed={active} data-active={active} {...props}>
      <Icon aria-hidden />
    </Button>
  </Tip>
);
