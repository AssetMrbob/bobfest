"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BrandLogo } from "@/components/ui/brand-logo";
import {
  LayoutDashboard,
  Inbox,
  Clock,
  CheckCircle,
  Palette,
  Settings,
  ExternalLink,
  ShieldAlert,
} from "lucide-react";
import { cn } from "@/lib/utils";

const NAV_ITEMS = [
  { label: "Overview", href: "/admin", icon: LayoutDashboard },
  { label: "Inbox", href: "/admin/inbox", icon: Inbox },
  { label: "Publishing Queue", href: "/admin/queue", icon: Clock },
  { label: "Published", href: "/admin/published", icon: CheckCircle },
  { label: "Templates", href: "/admin/templates", icon: Palette },
  { label: "Settings", href: "/admin/settings", icon: Settings },
];

export function AdminSidebar() {
  const pathname = usePathname();

  return (
    <aside className="hidden md:flex flex-col w-64 glass-panel-strong rounded-3xl shrink-0 min-h-[calc(100dvh-2rem)] sticky top-4 self-start overflow-hidden">
      {/* Brand Header */}
      <div className="h-16 px-4 flex items-center border-b border-white/60 justify-between">
        <Link href="/admin" className="inline-flex items-center gap-1.5 hover:opacity-90 transition-opacity min-w-0">
          <BrandLogo size="sm" />
          <span className="text-[10px] font-bold uppercase tracking-wider text-[#2563EB] px-2 py-0.5 bg-[#2563EB]/10 border border-[#2563EB]/20 rounded-full shrink-0">
            Admin
          </span>
        </Link>
      </div>

      {/* Navigation */}
      <nav className="flex-1 px-3 py-4 space-y-1">
        {NAV_ITEMS.map((item) => {
          const isActive = pathname === item.href;
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "flex items-center gap-3 px-3.5 py-2.5 text-xs font-semibold rounded-2xl transition-all",
                isActive
                  ? "glass-btn-primary text-white"
                  : "text-[#52667D] hover:text-[#182637] hover:bg-white/60"
              )}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      {/* Portal Status & Public Link */}
      <div className="p-4 border-t border-white/60 space-y-3">
        <div className="flex items-start gap-2 p-2.5 bg-white/55 border border-white/75 rounded-2xl text-[11px] text-[#52667D]">
          <ShieldAlert className="w-3.5 h-3.5 shrink-0 text-[#2563EB] mt-0.5" />
          <span>Protected Portal · Supabase Auth & RLS</span>
        </div>
        <Link
          href="/"
          className="flex items-center justify-between text-xs font-medium text-[#52667D] hover:text-[#182637] px-2.5 py-1.5 rounded-xl hover:bg-white/50 transition-colors"
        >
          <span>Lihat Halaman Publik</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </Link>
      </div>
    </aside>
  );
}
