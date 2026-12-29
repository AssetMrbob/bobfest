"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Bell, X } from "lucide-react";
import { cn } from "@/lib/utils";

interface ReviewAlertItem {
  key: string;
  code: string;
  message: string;
  status: "needs_review" | "pending";
  at: string;
  silent: boolean;
}

interface ReviewAlertsValue {
  count: number;
  items: ReviewAlertItem[];
  failed: boolean;
  refresh: () => void;
}

const POLL_MS = 30_000;
const SEEN_KEY = "bobfess_review_seen";
const PAGE_TITLE = "Admin · BOBFESS";

const ReviewAlertsContext = React.createContext<ReviewAlertsValue>({
  count: 0,
  items: [],
  failed: false,
  refresh: () => {},
});

export const useReviewAlerts = () => React.useContext(ReviewAlertsContext);

function alertTitle(status: ReviewAlertItem["status"]) {
  return status === "pending" ? "Fess Belum Dicek" : "Fess Perlu Ditinjau";
}

function alertHref(status: ReviewAlertItem["status"]) {
  return `/admin/inbox?status=${status}`;
}

function shortAgo(iso: string) {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60_000));
  if (minutes < 1) return "Baru saja";
  if (minutes < 60) return `${minutes} mnt`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} jam`;
  return `${Math.floor(minutes / 1440)} hari`;
}

function readSeen(): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(SEEN_KEY) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeSeen(keys: string[]) {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify(keys.slice(-300)));
  } catch {
    // Penyimpanan browser bisa dimatikan; notifikasi tetap jalan.
  }
}

/** Chrome di Android tidak mengizinkan notifikasi langsung dari halaman. */
function canUseDesktopAlert() {
  return typeof window !== "undefined" && "Notification" in window && !/Android/i.test(navigator.userAgent);
}

export function ReviewAlertsProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [count, setCount] = React.useState(0);
  const [items, setItems] = React.useState<ReviewAlertItem[]>([]);
  const [failed, setFailed] = React.useState(false);
  const [fresh, setFresh] = React.useState<ReviewAlertItem[]>([]);
  const toastRef = React.useRef<HTMLDivElement>(null);
  const seenRef = React.useRef<Set<string> | null>(null);
  const busyRef = React.useRef(false);
  const againRef = React.useRef(false);
  const pathRef = React.useRef(pathname);

  React.useEffect(() => {
    pathRef.current = pathname;
  }, [pathname]);

  const refresh = React.useCallback(async () => {
    if (busyRef.current) {
      againRef.current = true;
      return;
    }
    busyRef.current = true;
    try {
      do {
        againRef.current = false;
        const res = await fetch("/api/admin/review-alerts", { cache: "no-store" });
        if (!res.ok) throw new Error(String(res.status));
        const data = (await res.json()) as { count: number; items: ReviewAlertItem[] };
        setCount(data.count);
        setItems(data.items);
        setFailed(false);

        const seen = new Set([...readSeen(), ...(seenRef.current || [])]);
        const unseen = data.items.filter((item) => !seen.has(item.key));
        unseen.forEach((item) => seen.add(item.key));
        seenRef.current = seen;
        if (unseen.length > 0) writeSeen([...seen]);

        // Yang sudah selesai ditinjau tidak perlu tetap muncul di pemberitahuan.
        const activeKeys = new Set(data.items.map((item) => item.key));
        const toAnnounce = unseen.filter((item) => !item.silent);
        setFresh((prev) => {
          const kept = prev.filter((item) => activeKeys.has(item.key));
          if (toAnnounce.length === 0 && kept.length === prev.length) return prev;
          return [...toAnnounce, ...kept];
        });

        if (toAnnounce.length > 0) {
          showDesktopAlert(toAnnounce, (href) => router.push(href));
          if (pathRef.current === "/admin/inbox") router.refresh();
        }
      } while (againRef.current);
    } catch {
      setFailed(true);
    } finally {
      busyRef.current = false;
    }
  }, [router]);

  React.useEffect(() => {
    const first = setTimeout(refresh, 0);
    const timer = setInterval(refresh, POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);

  React.useEffect(() => {
    document.title = count > 0 ? `(${count}) ${PAGE_TITLE}` : PAGE_TITLE;
  }, [count, pathname]);

  React.useEffect(() => {
    const toast = toastRef.current;
    if (!toast?.showPopover) return;
    const isOpen = toast.matches(":popover-open");
    if (fresh.length > 0 && !isOpen) toast.showPopover();
    if (fresh.length === 0 && isOpen) toast.hidePopover();
  }, [fresh]);

  const value = React.useMemo(() => ({ count, items, failed, refresh }), [count, items, failed, refresh]);
  const newest = fresh[0];

  return (
    <ReviewAlertsContext.Provider value={value}>
      {children}
      <div role="region" aria-label="Pemberitahuan">
        <div ref={toastRef} popover="manual" className="review-toast" aria-live="polite">
          {newest && (
            <div className="flex items-start gap-1">
              <Link
                href={alertHref(newest.status)}
                onClick={() => setFresh([])}
                className="flex-1 min-w-0 p-3 rounded-2xl hover:bg-[#EFF6FF] active:scale-[.98] transition"
              >
                <span className="block text-sm font-bold text-[#182637]">
                  {fresh.length > 1 ? `${fresh.length} Fess Butuh Kamu Cek` : alertTitle(newest.status)}
                </span>
                <span className="block text-xs text-[#52667D] mt-0.5 truncate">{newest.message}</span>
              </Link>
              <button
                type="button"
                onClick={() => setFresh([])}
                className="w-11 h-11 shrink-0 inline-flex items-center justify-center rounded-full text-[#52667D] hover:bg-black/5 cursor-pointer"
                aria-label="Tutup pemberitahuan"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </div>
    </ReviewAlertsContext.Provider>
  );
}

function showDesktopAlert(fresh: ReviewAlertItem[], open: (href: string) => void) {
  if (!canUseDesktopAlert() || Notification.permission !== "granted") return;
  const newest = fresh[0];
  try {
    const alert = new Notification(
      fresh.length > 1 ? `${fresh.length} fess butuh kamu cek` : alertTitle(newest.status),
      { body: newest.message, icon: "/favicon.png", tag: newest.key }
    );
    alert.onclick = () => {
      window.focus();
      open(alertHref(newest.status));
      alert.close();
    };
  } catch {
    // Browser menolak; pemberitahuan di halaman tetap muncul.
  }
}

export function ReviewCountBadge({ className }: { className?: string }) {
  const { count } = useReviewAlerts();
  if (count === 0) return null;
  return (
    <span
      className={cn(
        "min-w-[18px] h-[18px] px-1 inline-flex items-center justify-center rounded-full bg-[#DC2626] text-white text-[10px] font-bold tabular-nums",
        className
      )}
    >
      {count > 99 ? "99+" : count}
      <span className="sr-only"> perlu ditinjau</span>
    </span>
  );
}

export function ReviewBell() {
  const { count, items, failed, refresh } = useReviewAlerts();
  const buttonRef = React.useRef<HTMLButtonElement>(null);
  const panelRef = React.useRef<HTMLDivElement>(null);
  const [permission, setPermission] = React.useState<NotificationPermission | "unsupported">("unsupported");

  const handleToggle = () => {
    const panel = panelRef.current;
    const button = buttonRef.current;
    if (!panel || !button) return;
    if (panel.matches(":popover-open")) {
      panel.hidePopover();
      return;
    }
    // Posisi dihitung di sini karena belum semua browser bisa menempelkan panel lewat CSS.
    const rect = button.getBoundingClientRect();
    panel.style.top = `${rect.bottom + 12}px`;
    const screenWidth = document.documentElement.clientWidth;
    const panelWidth = Math.min(360, screenWidth - 32);
    const right = Math.min(screenWidth - rect.right, screenWidth - panelWidth - 16);
    panel.style.right = `${Math.max(16, right)}px`;
    setPermission(canUseDesktopAlert() ? Notification.permission : "unsupported");
    panel.showPopover();
    refresh();
  };

  const close = () => panelRef.current?.hidePopover();

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        popoverTarget="review-panel"
        onClick={(e) => {
          e.preventDefault();
          handleToggle();
        }}
        className="relative w-11 h-11 inline-flex items-center justify-center rounded-full bg-white/60 hover:bg-white/90 border border-white/80 text-[#52667D] hover:text-[#182637] active:scale-[.96] transition cursor-pointer"
        aria-label={count > 0 ? `Notifikasi, ${count} fess perlu ditinjau` : "Notifikasi"}
      >
        <Bell className="w-4 h-4" />
        <ReviewCountBadge className="absolute -top-0.5 -right-0.5" />
      </button>

      <div ref={panelRef} id="review-panel" popover="auto" className="review-panel">
        <h2 className="px-3 pt-2 pb-1 text-sm font-bold text-[#182637]">Notifikasi</h2>

        {permission === "default" && (
          <button
            type="button"
            onClick={async () => setPermission(await Notification.requestPermission())}
            className="w-full min-h-[44px] my-1 px-3 rounded-2xl bg-[#EFF6FF] text-[#2563EB] text-xs font-semibold hover:bg-[#DBEAFE] active:scale-[.98] transition cursor-pointer"
          >
            Nyalakan notifikasi di komputer ini
          </button>
        )}
        {permission === "denied" && (
          <p className="px-3 py-2 text-xs text-[#854D0E]">
            Notifikasi diblokir. Izinkan lewat pengaturan situs di browser kamu.
          </p>
        )}

        {failed ? (
          <button
            type="button"
            onClick={refresh}
            className="w-full min-h-[44px] px-3 text-xs font-semibold text-[#B91C1C] cursor-pointer"
          >
            Notifikasi gagal dimuat. Coba lagi
          </button>
        ) : items.length === 0 ? (
          <p className="px-3 py-6 text-center text-xs text-[#52667D]">Semua fess sudah ditinjau</p>
        ) : (
          <ul className="space-y-1">
            {items.map((item) => (
              <li key={item.key}>
                <Link
                  href={alertHref(item.status)}
                  onClick={close}
                  className="block px-3 py-2.5 rounded-2xl bg-[#EFF6FF]/70 hover:bg-[#DBEAFE] transition-colors"
                >
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="text-xs font-bold text-[#182637]">{alertTitle(item.status)}</span>
                    <span className="shrink-0 text-[11px] text-[#52667D]">{shortAgo(item.at)}</span>
                  </span>
                  <span className="block text-xs text-[#52667D] mt-0.5 truncate">{item.message}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
