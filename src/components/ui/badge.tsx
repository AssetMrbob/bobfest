import * as React from "react";
import { cn } from "@/lib/utils";

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: "default" | "secondary" | "outline" | "success" | "warning" | "destructive";
}

export function Badge({
  className,
  variant = "default",
  ...props
}: BadgeProps) {
  const variantStyles = {
    default: "bg-white/70 text-[#182637] border border-white/80",
    secondary: "bg-white/50 text-[#52667D] border border-white/60",
    outline: "bg-transparent text-[#52667D] border border-[#52667D]/25",
    success: "bg-emerald-500/12 text-emerald-700 border border-emerald-500/25",
    warning: "bg-amber-500/12 text-amber-700 border border-amber-500/25",
    destructive: "bg-red-500/12 text-red-700 border border-red-500/25",
  };

  return (
    <span
      className={cn(
        "inline-flex items-center px-2.5 py-0.5 text-xs font-semibold rounded-full tracking-tight",
        variantStyles[variant],
        className
      )}
      {...props}
    />
  );
}
