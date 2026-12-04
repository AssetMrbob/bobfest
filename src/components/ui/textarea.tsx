import * as React from "react";
import { cn } from "@/lib/utils";

export interface TextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  error?: boolean;
}

/**
 * Mobile-First Textarea
 * Uses text-base (16px) on mobile to prevent iOS Safari auto-zoom,
 * adapting to sm:text-sm on larger screens.
 */
export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, error, ...props }, ref) => {
    return (
      <textarea
        className={cn(
          "w-full px-4 py-3 text-base sm:text-sm bg-white/70 text-[#182637] placeholder:text-[#52667D]/70 border border-white/80 rounded-2xl transition-all resize-none focus:bg-white/90 focus:border-[#60A5FA] focus:ring-2 focus:ring-[#2563EB]/20 focus:outline-none disabled:bg-white/40 disabled:text-[#52667D] disabled:cursor-not-allowed",
          error && "border-[#EF4444] focus:border-[#EF4444] focus:ring-[#EF4444]/20",
          className
        )}
        ref={ref}
        {...props}
      />
    );
  }
);
Textarea.displayName = "Textarea";
