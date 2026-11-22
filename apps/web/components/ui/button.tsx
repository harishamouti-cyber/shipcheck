import * as React from "react";
import { Slot } from "radix-ui";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap font-medium transition-[background-color,color,box-shadow,transform] duration-150 ease-out disabled:pointer-events-none disabled:opacity-45 active:translate-y-px [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        ink: "bg-ink text-white hover:bg-[#2a2e33]",
        sheet: "bg-sheet text-ink shadow-[0_1px_0_rgba(21,23,26,.08),0_1px_3px_rgba(21,23,26,.10)] hover:bg-paper",
        outline: "border border-rule bg-sheet text-ink hover:border-ink",
        ghost: "text-ink-2 hover:bg-paper-2 hover:text-ink",
        danger: "border border-rule bg-sheet text-red-text hover:border-red hover:bg-red-tint",
        cyan: "bg-cyan text-ink hover:bg-cyan-deep hover:text-white",
      },
      size: {
        sm: "h-8 rounded-[6px] px-3 text-sm",
        md: "h-10 rounded-[7px] px-4 text-[15px]",
        lg: "h-12 rounded-[8px] px-5 text-base",
      },
    },
    defaultVariants: { variant: "ink", size: "md" },
  },
);

export function Button({
  className,
  variant,
  size,
  asChild,
  ...props
}: React.ComponentProps<"button"> & VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "button";
  return <Comp className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}
