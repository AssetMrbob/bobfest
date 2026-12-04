"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { AdminSidebar } from "./admin-sidebar";
import { AdminNavbar } from "./admin-navbar";
import { AdminBottomNav } from "./admin-bottom-nav";

export function AdminLayoutShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isLoginPage = pathname === "/admin/login";

  if (isLoginPage) {
    return <>{children}</>;
  }

  return (
    <div className="liquid-bg-admin min-h-dvh flex text-[#182637] p-0 md:p-4 md:gap-4">
      <AdminSidebar />
      <div className="flex-1 flex flex-col min-w-0 pb-20 md:pb-0 gap-3 md:gap-4">
        <AdminNavbar />
        <main className="flex-1 px-3.5 sm:px-4 md:px-0 py-1 max-w-6xl w-full mx-auto">
          {children}
        </main>
        <AdminBottomNav />
      </div>
    </div>
  );
}
