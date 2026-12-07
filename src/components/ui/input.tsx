import * as React from "react";
import { cn } from "@/lib/utils";

export interface InputProps
  extends React.InputHTMLAttributes<HTMLInputElement> {
  error?: boolean;
}

/**
 * Mobile-First Input
 * Uses text-base (16px) on mobile to prevent iOS Safari auto-zoom,
 * adapting to sm:text-sm on larger screens.
 * Provides 44px (h-11) touch target on mobile viewports.
 */
export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type = "text", error, ...props }, ref) => {
    return (
      <input
        type={type}
        className={cn(
          "w-full h-11 sm:h-10 px-4 py-2 text-base sm:text-sm bg-white/90 text-[#182637] placeholder:text-[#52667D]/75 border border-[#6482A0]/30 rounded-2xl shadow-[inset_0_1px_2px_rgba(30,80,130,0.06)] transition-all focus:bg-white focus:border-[#2563EB] focus:ring-3 focus:ring-[#2563EB]/15 focus:outline-none disabled:bg-white/55 disabled:text-[#52667D]/75 disabled:border-[#6482A0]/20 disabled:cursor-not-allowed",
          error && "border-[#EF4444] focus:border-[#EF4444] focus:ring-[#EF4444]/20",
          className
        )}
        ref={ref}
        {...props}
      />
    );
  }
);
Input.displayName = "Input";
