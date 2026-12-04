"use client";

import * as React from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Clock,
  Copy,
  Check,
  ExternalLink,
  Calendar,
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
  const [copiedLink, setCopiedLink] = React.useState(false);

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
    <div className="min-h-screen bg-[#FFFFFF] text-[#171717] flex flex-col justify-between">
      {/* Top Navigation */}
      <header className="border-b border-[#E5E7EB] bg-[#FFFFFF] sticky top-0 z-30">
        <div className="max-w-lg mx-auto px-4 sm:px-6 h-14 flex items-center justify-between">
          <Link
            href="/"
            className="flex items-center gap-2 hover:opacity-80 transition-opacity"
          >
            <div className="w-7 h-7 rounded-lg bg-[#2563EB] flex items-center justify-center text-white font-bold text-xs">
              B
            </div>
            <span className="font-semibold text-sm tracking-tight text-[#171717]">
              Kampung Inggris Fess
            </span>
          </Link>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-lg w-full mx-auto px-4 sm:px-6 py-8 space-y-6">
        {/* Current Status Card */}
        <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl p-6 space-y-4">
          <div>
            <span
              className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold border ${
                data.status === "published"
                  ? "bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]"
                  : data.status === "rejected"
                  ? "bg-[#FEF2F2] text-[#991B1B] border-[#FECACA]"
                  : data.status === "delayed"
                  ? "bg-[#FFFBEB] text-[#92400E] border-[#FDE68A]"
                  : data.status === "scheduled" || data.status === "approved"
                  ? "bg-[#EFF6FF] text-[#1E40AF] border-[#BFDBFE]"
                  : "bg-[#FAFAFA] text-[#4B5563] border-[#E5E7EB]"
              }`}
            >
              {data.statusDetails.badgeLabel}
            </span>
          </div>

          <div className="space-y-1.5">
            <h1 className="text-xl font-bold tracking-tight text-[#171717]">
              {data.statusDetails.headline}
            </h1>
            <p className="text-sm text-[#525252] leading-relaxed">
              {data.statusDetails.description}
            </p>
          </div>

          {/* Schedule (Hidden if rejected or already published) */}
          {showSchedule && data.schedule && (
            <div className="bg-[#FAFAFA] border border-[#E5E7EB] rounded-xl p-4 space-y-1.5 mt-2">
              <div className="flex items-center gap-1.5 text-xs font-medium text-[#737373]">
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
              <p className="text-base font-bold text-[#171717]">
                {data.schedule.formattedScheduleWIB}
              </p>
              {!data.schedule.isConfirmed && (
                <p className="text-[11px] text-[#737373]">
                  Jadwal dapat berubah sesuai antrean.
                </p>
              )}
            </div>
          )}
        </div>

        {/* Live Publication Links (Only when published) */}
        {data.status === "published" && data.publishedLinks && (
          <div className="bg-[#ECFDF5] border border-[#A7F3D0] rounded-2xl p-5 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#065F46]">
              <CheckCircle2 className="w-4 h-4 text-[#059669]" />
              <span>Lihat Fess kamu</span>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              {data.publishedLinks.instagramUrl && (
                <a
                  href={data.publishedLinks.instagramUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 px-4 py-2.5 bg-[#FFFFFF] border border-[#A7F3D0] hover:bg-[#F0FDF4] rounded-xl text-xs font-semibold text-[#065F46] inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <span>Instagram</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}

              {data.publishedLinks.threadsUrl && (
                <a
                  href={data.publishedLinks.threadsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 px-4 py-2.5 bg-[#FFFFFF] border border-[#A7F3D0] hover:bg-[#F0FDF4] rounded-xl text-xs font-semibold text-[#065F46] inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <span>Threads</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          </div>
        )}

        {/* Story Preview */}
        <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl p-5 space-y-3">
          {data.recipient && (
            <p className="text-xs text-[#737373]">
              Untuk: <span className="font-semibold text-[#171717]">{data.recipient}</span>
            </p>
          )}

          <div className="space-y-2.5">
            {data.slides.map((s) => (
              <div
                key={s.slideOrder}
                className="bg-[#FAFAFA] border border-[#E5E7EB] rounded-xl p-3.5 text-sm text-[#171717] leading-relaxed whitespace-pre-wrap break-words"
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
              className="text-xs font-medium text-[#737373] hover:text-[#171717] underline transition-colors"
            >
              Kirim Fess Lainnya
            </Link>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="border-t border-[#E5E7EB] py-5 text-center text-[11px] text-[#737373]">
        <p>Kampung Inggris Fess · Jadwal tayang: 12:00, 15:00 & 19:00 WIB</p>
      </footer>
    </div>
  );
}
