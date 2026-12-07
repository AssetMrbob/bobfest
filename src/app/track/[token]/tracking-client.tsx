"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BrandLogo } from "@/components/ui/brand-logo";
import {
  CheckCircle2,
  Clock,
  Copy,
  Check,
  ExternalLink,
  Calendar,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { FessTrackingStatus } from "@/lib/security/tracking-token";

export interface TrackingDataProps {
  publicCode: string;
  recipient: string | null;
  createdAt: string;
  createdWibFormatted: string;
  slides: Array<{ slideOrder: number; message: string }>;
  status: FessTrackingStatus;
  statusDetails: {
    badgeLabel: string;
    headline: string;
    description: string;
    stepIndex: number;
    isTerminalFailure?: boolean;
  };
  schedule: {
    isConfirmed: boolean;
    formattedScheduleWIB: string;
    explanation: string;
  } | null;
  publishedLinks: {
    instagramUrl: string | null;
    threadsUrl: string | null;
    publishedAtWib?: string | null;
  } | null;
}

export function TrackingClient({ data }: { data: TrackingDataProps }) {
  const router = useRouter();
  const [copiedLink, setCopiedLink] = React.useState(false);
  const [isRefreshing, setIsRefreshing] = React.useState(false);

  const handleRefresh = () => {
    setIsRefreshing(true);
    router.refresh();
    setTimeout(() => setIsRefreshing(false), 700);
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      // Fallback
    }
  };

  const showSchedule = data.status !== "rejected" && data.status !== "published" && data.schedule;

  return (
    <div className="liquid-bg-public min-h-dvh text-[#182637] flex flex-col justify-center items-center px-3 sm:px-5 py-4 sm:py-8 pb-[max(1.5rem,env(safe-area-inset-bottom,1.5rem))]">
      {/* Unified Outer Master Container */}
      <div className="w-full max-w-[560px] mx-auto glass-master-container rounded-[30px] sm:rounded-[32px] p-3 sm:p-5 flex flex-col gap-4 sm:gap-5">
        {/* Top Floating Glass Header */}
        <header className="w-full">
          <div className="glass-pill rounded-full px-4 sm:px-5 h-14 flex items-center justify-between">
            <Link
              href="/"
              className="min-h-[44px] inline-flex items-center hover:opacity-90 transition-opacity"
            >
              <BrandLogo size="md" />
            </Link>

            <button
              type="button"
              onClick={handleRefresh}
              className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/75 hover:bg-white text-xs font-semibold text-[#182637] border border-[#6482A0]/25 shadow-[inset_0_1px_1px_rgba(255,255,255,0.95)] transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#2563EB] ${isRefreshing ? "animate-spin" : ""}`} />
              <span>Perbarui</span>
            </button>
          </div>
        </header>

        {/* Main Content */}
        <main className="w-full space-y-4">
        {/* Current Status Card */}
        <div className="glass-panel-strong rounded-[28px] p-6 space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span
              className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold border ${
                data.status === "published"
                  ? "bg-emerald-500/15 text-emerald-700 border-emerald-500/25"
                  : data.status === "rejected"
                  ? "bg-red-500/15 text-red-700 border-red-500/25"
                  : data.status === "delayed"
                  ? "bg-amber-500/15 text-amber-700 border-amber-500/25"
                  : data.status === "scheduled" || data.status === "approved"
                  ? "bg-[#2563EB]/12 text-[#2563EB] border-[#2563EB]/25"
                  : "bg-white/70 text-[#52667D] border-white/80"
              }`}
            >
              {data.statusDetails.badgeLabel}
            </span>

            <span className="text-[11px] font-mono text-[#52667D]">
              {data.publicCode}
            </span>
          </div>

          <div className="space-y-1.5">
            <h1 className="text-xl font-bold tracking-tight text-[#182637]">
              {data.statusDetails.headline}
            </h1>
            <p className="text-sm text-[#52667D] leading-relaxed">
              {data.statusDetails.description}
            </p>
          </div>

          {/* Schedule (Hidden if rejected or already published) */}
          {showSchedule && data.schedule && (
            <div className="bg-white/65 border border-white/80 rounded-2xl p-4 space-y-1.5 mt-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#52667D]">
                {data.schedule.isConfirmed ? (
                  <Calendar className="w-3.5 h-3.5 text-[#2563EB]" />
                ) : (
                  <Clock className="w-3.5 h-3.5 text-[#2563EB]" />
                )}
                <span>
                  {data.schedule.isConfirmed
                    ? "Jadwal tayang"
                    : "Estimasi tayang jika disetujui"}
                </span>
              </div>
              <p className="text-base font-bold text-[#182637]">
                {data.schedule.formattedScheduleWIB}
              </p>
              {!data.schedule.isConfirmed && (
                <p className="text-[11px] text-[#52667D]">
                  Jadwal dapat berubah sesuai antrean.
                </p>
              )}
            </div>
          )}
        </div>

        {/* Live Publication Links (Only when published) */}
        {data.status === "published" && data.publishedLinks && (
          <div className="glass-panel-strong rounded-[24px] p-5 space-y-3 border-emerald-500/30">
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              <span>Lihat Fess kamu</span>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              {data.publishedLinks.instagramUrl && (
                <a
                  href={data.publishedLinks.instagramUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 px-4 py-2.5 bg-white/80 border border-white/90 hover:bg-white rounded-full text-xs font-semibold text-[#182637] inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <span>Instagram</span>
                  <ExternalLink className="w-3.5 h-3.5 text-[#2563EB]" />
                </a>
              )}

              {data.publishedLinks.threadsUrl && (
                <a
                  href={data.publishedLinks.threadsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 px-4 py-2.5 bg-white/80 border border-white/90 hover:bg-white rounded-full text-xs font-semibold text-[#182637] inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <span>Threads</span>
                  <ExternalLink className="w-3.5 h-3.5 text-[#2563EB]" />
                </a>
              )}
            </div>
          </div>
        )}

        {/* Story Preview */}
        <div className="glass-panel rounded-[24px] p-5 space-y-3">
          {data.recipient && (
            <p className="text-xs text-[#52667D]">
              Untuk: <span className="font-semibold text-[#182637]">{data.recipient}</span>
            </p>
          )}

          <div className="space-y-2.5">
            {data.slides.map((s) => (
              <div
                key={s.slideOrder}
                className="bg-white/70 border border-white/80 rounded-2xl p-3.5 text-sm text-[#182637] leading-relaxed whitespace-pre-wrap break-words"
              >
                {s.message}
              </div>
            ))}
          </div>
        </div>

        {/* Actions */}
        <div className="space-y-3 pt-1 text-center">
          <Button
            onClick={handleCopyLink}
            variant="primary"
            size="lg"
            className="w-full text-sm font-semibold inline-flex items-center justify-center gap-2"
          >
            {copiedLink ? (
              <Check className="w-4 h-4" />
            ) : (
              <Copy className="w-4 h-4" />
            )}
            <span>{copiedLink ? "Link tersalin!" : "Salin link pelacakan"}</span>
          </Button>

          <div className="pt-1">
            <Link
              href="/"
              className="text-xs font-semibold text-[#52667D] hover:text-[#182637] underline transition-colors"
            >
              Kirim Fess Lainnya
            </Link>
          </div>
        </div>
        </main>

        {/* Footer inside Master Container */}
        <footer className="glass-pill rounded-3xl px-4 py-3 text-center text-[11px] text-[#52667D]">
          <p>Anonim · Jadwal tayang: 12.00, 15.00, dan 19.00 WIB</p>
        </footer>
      </div>
    </div>
  );
}
