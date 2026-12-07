import * as React from "react";
import { cn } from "@/lib/utils";

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "outline" | "ghost" | "destructive";
  size?: "sm" | "md" | "lg";
  isLoading?: boolean;
}

/**
 * Mobile-First Button
 * Ensures minimum 44×44px touch target on mobile viewports for accessibility and ergonomic tapping.
 */
export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant = "primary",
      size = "md",
      isLoading = false,
      children,
      disabled,
      ...props
    },
    ref
  ) => {
    const baseStyles =
      "inline-flex items-center justify-center font-semibold transition-all focus-visible:outline-2 focus-visible:outline-[#2563EB] focus-visible:outline-offset-2 disabled:opacity-50 disabled:pointer-events-none select-none rounded-full cursor-pointer touch-manipulation";

    const variantStyles = {
      primary:
        "glass-btn-primary text-[#FFFFFF]",
      secondary:
        "bg-white/60 text-[#182637] border border-[#6482A0]/28 shadow-[inset_0_1px_1px_rgba(255,255,255,0.92),inset_0_-1px_2px_rgba(70,110,160,0.06),0_4px_12px_rgba(30,80,130,0.08)] hover:bg-white/85 active:bg-white/95",
      outline:
        "bg-white/35 text-[#182637] border border-[#6482A0]/30 shadow-[inset_0_1px_1px_rgba(255,255,255,0.85)] hover:bg-white/65 active:bg-white/85",
      ghost:
        "bg-transparent text-[#52667D] hover:text-[#182637] hover:bg-white/55",
      destructive:
        "bg-[#EF4444] text-[#FFFFFF] border border-[#DC2626] shadow-[inset_0_1px_1px_rgba(255,255,255,0.35),0_6px_16px_rgba(220,38,38,0.28)] hover:bg-[#DC2626] active:bg-[#B91C1C]",
    };

    const sizeStyles = {
      sm: "min-h-[44px] sm:min-h-0 sm:h-8 px-3 text-xs tracking-tight",
      md: "min-h-[44px] h-11 sm:h-10 px-4 text-sm tracking-tight",
      lg: "min-h-[48px] h-12 sm:h-11 px-5 text-base tracking-tight",
    };

    return (
      <button
        ref={ref}
        disabled={disabled || isLoading}
        className={cn(baseStyles, variantStyles[variant], sizeStyles[size], className)}
        {...props}
      >
        {isLoading && (
          <svg
            className="animate-spin -ml-1 mr-2 h-4 w-4 text-current"
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <circle
              className="opacity-25"
              cx="12"
              cy="12"
              r="10"
              stroke="currentColor"
              strokeWidth="3"
            />
            <path
              className="opacity-75"
              fill="currentColor"
              d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
            />
          </svg>
        )}
        {children}
      </button>
    );
  }
);
Button.displayName = "Button";
