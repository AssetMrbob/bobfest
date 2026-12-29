"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, X, ExternalLink, LogOut } from "lucide-react";
import { cn } from "@/lib/utils";
import { ReviewBell } from "./review-alerts";
import { signOutAdmin } from "@/app/admin/actions";

const NAV_ITEMS = [
  { label: "Ringkasan", href: "/admin" },
  { label: "Fess Masuk", href: "/admin/inbox" },
  { label: "Antrean Tayang", href: "/admin/queue" },
  { label: "Sudah Tayang", href: "/admin/published" },
  { label: "Template", href: "/admin/templates" },
  { label: "Pengaturan", href: "/admin/settings" },
];

export function AdminNavbar() {
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const pathname = usePathname();

  const currentLabel = NAV_ITEMS.find((n) => n.href === pathname)?.label || "Admin";

  return (
    <>
      <div className="sticky top-2 md:top-0 z-40">
        <header className="h-14 glass-panel-strong rounded-full px-4 sm:px-5 flex items-center justify-between w-full">
          <div className="flex items-center gap-2">
            {/* Hamburger toggle with 44×44px touch target */}
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="md:hidden w-10 h-10 -ml-1 flex items-center justify-center text-[#52667D] hover:text-[#182637] hover:bg-white/60 rounded-full transition-colors cursor-pointer"
              aria-label="Buka menu"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>

            <div className="flex items-center gap-1.5 text-xs font-medium">
              <span className="text-[#52667D] hidden sm:inline">BOBFESS</span>
              <span className="text-[#52667D]/50 hidden sm:inline">/</span>
              <span className="text-[#182637] font-bold">{currentLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <ReviewBell />
            <form action={signOutAdmin}>
              <button
                type="submit"
                className="min-h-[38px] px-3 inline-flex items-center justify-center gap-1.5 rounded-full bg-white/60 hover:bg-white/90 border border-white/80 text-[#52667D] hover:text-[#182637] font-semibold transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Keluar</span>
              </button>
            </form>
          </div>
        </header>
      </div>

      {/* Mobile Drawer (Accessible with safe-area padding) */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 top-[4.75rem] z-50 bg-[#182637]/30 backdrop-blur-xs md:hidden flex flex-col px-3.5">
          <div className="glass-panel-readable rounded-3xl p-3 space-y-1 pb-[max(1rem,env(safe-area-inset-bottom))]">
            {NAV_ITEMS.map((item) => {
              const isActive = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className={cn(
                    "min-h-[44px] flex items-center px-4 py-2.5 text-sm font-semibold rounded-2xl transition-colors cursor-pointer",
                    isActive
                      ? "glass-btn-primary text-white"
                      : "text-[#52667D] hover:text-[#182637] hover:bg-white/60"
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
            <div className="pt-2 mt-2 border-t border-white/60">
              <Link
                href="/"
                onClick={() => setMobileMenuOpen(false)}
                className="min-h-[44px] flex items-center justify-between px-4 py-2 text-xs font-medium text-[#52667D] hover:text-[#182637]"
              >
                <span>Lihat Halaman Publik</span>
                <ExternalLink className="w-4 h-4" />
              </Link>
            </div>
          </div>
          <div
            className="flex-1"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
        </div>
      )}
    </>
  );
}
