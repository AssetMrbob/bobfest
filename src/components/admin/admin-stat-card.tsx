import * as React from "react";
import { cn } from "@/lib/utils";

interface AdminStatCardProps {
  label: string;
  value: string | number;
  subValue?: string;
  status?: "default" | "warning" | "success";
  className?: string;
}

export function AdminStatCard({
  label,
  value,
  subValue,
  status = "default",
  className,
}: AdminStatCardProps) {
  const statusColor = {
    default: "text-[#182637]",
    warning: "text-amber-700",
    success: "text-emerald-700",
  }[status];

  return (
    <div
      className={cn(
        "p-3.5 sm:p-4 glass-panel-strong rounded-3xl flex flex-col justify-between",
        className
      )}
    >
      <span className="text-[11px] sm:text-xs font-semibold text-[#52667D] tracking-tight leading-tight">
        {label}
      </span>
      <div className="mt-1.5 sm:mt-2 flex items-baseline justify-between">
        <span className={cn("text-xl sm:text-2xl font-bold tracking-tight tabular-nums", statusColor)}>
          {value}
        </span>
        {subValue && (
          <span className="text-[10px] sm:text-[11px] font-medium text-[#52667D] tabular-nums">
            {subValue}
          </span>
        )}
      </div>
    </div>
  );
}
