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
          "w-full h-11 sm:h-10 px-4 py-2 text-base sm:text-sm bg-white/70 text-[#182637] placeholder:text-[#52667D]/70 border border-white/80 rounded-2xl transition-all focus:bg-white/90 focus:border-[#60A5FA] focus:ring-2 focus:ring-[#2563EB]/20 focus:outline-none disabled:bg-white/40 disabled:text-[#52667D] disabled:cursor-not-allowed",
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
