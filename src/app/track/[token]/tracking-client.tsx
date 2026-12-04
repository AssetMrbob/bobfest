"use client";

import * as React from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Clock,
  Copy,
  Check,
  ExternalLink,
  ChevronRight,
  ShieldCheck,
  Calendar,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { FessTrackingStatus } from "@/lib/security/tracking-token";

export interface TrackingDataProps {
  publicCode: string;
  recipient: string | null;
  createdAt: string; // ISO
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

  const currentStep = data.statusDetails.stepIndex;
  const isRejected = data.status === "rejected";
  const isDelayed = data.status === "delayed";

  const steps = [
    { label: "Diterima", desc: "Masuk antrean" },
    { label: "Moderasi", desc: "Tinjau privasi" },
    { label: "Disetujui", desc: "Siap tayang" },
    { label: "Terjadwal", desc: "Slot dipesan" },
    { label: "Tayang", desc: "Publikasi live" },
  ];

  return (
    <div className="min-h-screen bg-[#FFFFFF] text-[#171717] flex flex-col justify-between">
      {/* Top Navigation */}
      <header className="border-b border-[#E5E7EB] bg-[#FFFFFF] sticky top-0 z-30">
        <div className="max-w-xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between">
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

          <span className="text-[11px] font-mono text-[#737373] bg-[#FAFAFA] border border-[#E5E7EB] px-2.5 py-1 rounded-md">
            {data.publicCode}
          </span>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        {/* Status Card */}
        <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl p-5 sm:p-6 space-y-5 shadow-xs">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <span className="text-[11px] font-medium text-[#737373] uppercase tracking-wider block">
                Status Pelacakan
              </span>
              <h1 className="text-lg sm:text-xl font-bold tracking-tight text-[#171717]">
                {data.statusDetails.headline}
              </h1>
            </div>

            <span
              className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold border ${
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

          <p className="text-xs sm:text-sm text-[#525252] leading-relaxed">
            {data.statusDetails.description}
          </p>

          {/* Stepper Progress Bar (Only when not rejected) */}
          {!isRejected && (
            <div className="pt-2">
              <div className="grid grid-cols-5 gap-1.5 sm:gap-2">
                {steps.map((step, idx) => {
                  const isCompleted = idx <= currentStep && !isDelayed;
                  const isCurrent = idx === currentStep;
                  return (
                    <div key={step.label} className="space-y-1.5">
                      <div
                        className={`h-1.5 rounded-full transition-colors ${
                          isCompleted
                            ? "bg-[#2563EB]"
                            : isDelayed && isCurrent
                            ? "bg-[#F59E0B]"
                            : "bg-[#E5E7EB]"
                        }`}
                      />
                      <div className="hidden sm:block">
                        <span
                          className={`text-[11px] font-medium block leading-tight ${
                            isCompleted || isCurrent
                              ? "text-[#171717]"
                              : "text-[#9CA3AF]"
                          }`}
                        >
                          {step.label}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Schedule & Timing Info Card */}
        {data.schedule && (
          <div className="bg-[#FAFAFA] border border-[#E5E7EB] rounded-2xl p-5 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#171717]">
              {data.schedule.isConfirmed ? (
                <ShieldCheck className="w-4 h-4 text-[#2563EB]" />
              ) : (
                <Clock className="w-4 h-4 text-[#2563EB]" />
              )}
              <span>
                {data.schedule.isConfirmed
                  ? "Jadwal Tayang Dikonfirmasi"
                  : "Estimasi Jadwal Tayang (Jika Lolos Moderasi)"}
              </span>
            </div>

            <div className="text-sm sm:text-base font-bold text-[#171717] flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#737373] shrink-0" />
              <span>{data.schedule.formattedScheduleWIB}</span>
            </div>

            <p className="text-xs text-[#737373] leading-relaxed">
              {data.schedule.explanation}
            </p>
          </div>
        )}

        {/* Live Publication Links (Displayed ONLY when published) */}
        {data.status === "published" && data.publishedLinks && (
          <div className="bg-[#ECFDF5] border border-[#A7F3D0] rounded-2xl p-5 space-y-3.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#065F46]">
              <CheckCircle2 className="w-4 h-4 text-[#059669]" />
              <span>Tautan Publikasi Resmi</span>
            </div>

            <p className="text-xs text-[#065F46] leading-relaxed">
              Cerita kamu telah terbit! Lihat respon komunitas di platform resmi berikut:
            </p>

            <div className="flex flex-col sm:flex-row gap-2 pt-1">
              {data.publishedLinks.instagramUrl && (
                <a
                  href={data.publishedLinks.instagramUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 px-4 py-2.5 bg-[#FFFFFF] border border-[#A7F3D0] hover:bg-[#F0FDF4] rounded-xl text-xs font-semibold text-[#065F46] inline-flex items-center justify-center gap-2 transition-colors shadow-2xs"
                >
                  <span>Lihat di Instagram</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}

              {data.publishedLinks.threadsUrl && (
                <a
                  href={data.publishedLinks.threadsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 px-4 py-2.5 bg-[#FFFFFF] border border-[#A7F3D0] hover:bg-[#F0FDF4] rounded-xl text-xs font-semibold text-[#065F46] inline-flex items-center justify-center gap-2 transition-colors shadow-2xs"
                >
                  <span>Lihat di Threads</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          </div>
        )}

        {/* Submission Summary Card (Safe Preview) */}
        <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-[#E5E7EB]">
            <span className="text-xs font-semibold text-[#171717]">
              Isi Cerita Kamu
            </span>
            <span className="text-[11px] text-[#737373]">
              Dikirim: {data.createdWibFormatted}
            </span>
          </div>

          {data.recipient && (
            <div className="text-xs text-[#737373]">
              Kepada: <span className="font-semibold text-[#171717]">{data.recipient}</span>
            </div>
          )}

          <div className="space-y-3">
            {data.slides.map((s) => (
              <div
                key={s.slideOrder}
                className="bg-[#FAFAFA] border border-[#E5E7EB] rounded-xl p-3.5 text-xs text-[#171717] leading-relaxed whitespace-pre-wrap break-words"
              >
                {data.slides.length > 1 && (
                  <span className="text-[10px] font-mono text-[#737373] uppercase tracking-wider block mb-1">
                    Slide {s.slideOrder}
                  </span>
                )}
                {s.message}
              </div>
            ))}
          </div>

          <div className="pt-1 flex items-center justify-between text-[11px] text-[#737373]">
            <span>Identitas pengirim: 100% Anonim</span>
            <span>Kampung Inggris Fess</span>
          </div>
        </div>

        {/* Actions & Sharing */}
        <div className="space-y-3 pt-2">
          <Button
            onClick={handleCopyLink}
            variant="outline"
            size="lg"
            className="w-full text-xs font-semibold inline-flex items-center justify-center gap-2"
          >
            {copiedLink ? (
              <Check className="w-4 h-4 text-emerald-600" />
            ) : (
              <Copy className="w-4 h-4" />
            )}
            <span>{copiedLink ? "Link Pelacakan Tersalin!" : "Salin Link Pelacakan Ini"}</span>
          </Button>

          <Link href="/" className="block">
            <Button
              variant="ghost"
              size="md"
              className="w-full text-xs text-[#737373] hover:text-[#171717] inline-flex items-center justify-center gap-1.5"
            >
              <span>Kirim Cerita Baru</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </Button>
          </Link>
        </div>
      </main>

      {/* Footer */}
      <footer className="border-t border-[#E5E7EB] py-6 text-center text-[11px] text-[#737373]">
        <p>Kampung Inggris Fess · Platform Menfess Anonim Terpercaya</p>
        <p className="mt-1">Jadwal Penayangan Resmi: 12:00, 15:00 & 19:00 WIB</p>
      </footer>
    </div>
  );
}
