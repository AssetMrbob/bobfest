"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutDashboard, Inbox, Clock, CheckCircle, Settings } from "lucide-react";
import { cn } from "@/lib/utils";
import { ReviewCountBadge } from "./review-alerts";

const BOTTOM_NAV_ITEMS = [
  { label: "Ringkasan", href: "/admin", icon: LayoutDashboard },
  { label: "Masuk", href: "/admin/inbox", icon: Inbox },
  { label: "Antrean", href: "/admin/queue", icon: Clock },
  { label: "Tayang", href: "/admin/published", icon: CheckCircle },
  { label: "Atur", href: "/admin/settings", icon: Settings },
];

export function AdminBottomNav() {
  const pathname = usePathname();

  return (
    <nav
      className="md:hidden fixed bottom-3 left-3 right-3 z-40 glass-panel-strong rounded-full px-2 pb-[env(safe-area-inset-bottom,0px)]"
      aria-label="Menu utama"
    >
      <div className="flex items-center justify-around h-14">
        {BOTTOM_NAV_ITEMS.map((item) => {
          const isActive = pathname === item.href;
          const Icon = item.icon;

          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "flex flex-col items-center justify-center flex-1 h-full min-h-[44px] min-w-[44px] rounded-full transition-colors",
                isActive ? "text-[#2563EB] font-semibold" : "text-[#52667D] hover:text-[#182637]"
              )}
            >
              <span className="relative">
                <Icon className="w-5 h-5" />
                {item.href === "/admin/inbox" && (
                  <ReviewCountBadge className="absolute -top-2 left-3" />
                )}
              </span>
              <span className="text-[10px] font-semibold tracking-tight mt-0.5">
                {item.label}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
