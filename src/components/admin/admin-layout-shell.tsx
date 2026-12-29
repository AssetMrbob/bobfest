"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { AdminSidebar } from "./admin-sidebar";
import { AdminNavbar } from "./admin-navbar";
import { AdminBottomNav } from "./admin-bottom-nav";
import { ReviewAlertsProvider } from "./review-alerts";

export function AdminLayoutShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isLoginPage = pathname === "/admin/login";

  if (isLoginPage) {
    return <>{children}</>;
  }

  return (
    <ReviewAlertsProvider>
    <div className="liquid-bg-admin min-h-dvh flex text-[#182637] p-2 sm:p-3.5 md:p-4">
      {/* Unified Outer Dashboard Glass Shell */}
      <div className="w-full max-w-7xl mx-auto flex-1 flex glass-master-container rounded-[28px] md:rounded-[32px] p-2.5 sm:p-4 md:p-5 gap-3 md:gap-4 min-w-0">
        <AdminSidebar />
        <div className="flex-1 flex flex-col min-w-0 pb-20 md:pb-0 gap-3 md:gap-4">
          <AdminNavbar />
          <main className="flex-1 w-full min-w-0">
            {children}
          </main>
          <AdminBottomNav />
        </div>
      </div>
    </div>
    </ReviewAlertsProvider>
  );
}
