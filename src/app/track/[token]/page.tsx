import { Suspense } from "react";
import { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { BrandLogo } from "@/components/ui/brand-logo";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { getClientHmac, checkRateLimitPersistent } from "@/lib/security/rate-limit";
import {
  hashTrackingToken,
  resolveTrackingStatus,
  TRACKING_STATUS_CONFIG,
} from "@/lib/security/tracking-token";
import {
  estimatePublicationSchedule,
  formatWibSchedule,
} from "@/lib/publishing/queue-estimator";
import { TrackingClient, TrackingDataProps } from "./tracking-client";
import { Button } from "@/components/ui/button";

function getCurrentWibDateString(): string {
  const jakartaOffsetMs = 7 * 60 * 60 * 1000;
  return new Date(Date.now() + jakartaOffsetMs).toISOString().slice(0, 10);
}

export const metadata: Metadata = {
  title: "Lacak Status Menfess · Kampung Inggris Fess",
  description: "Pantau status moderasi dan jadwal publikasi cerita kamu secara anonim dan privat.",
  robots: {
    index: false,
    follow: false,
  },
};

interface PageProps {
  params: Promise<{
    token: string;
  }>;
}

export default function TrackingPage({ params }: PageProps) {
  return (
    <Suspense
      fallback={
        <div className="liquid-bg-public min-h-dvh flex items-center justify-center px-3 sm:px-5 py-6">
          <div className="w-full max-w-[560px] mx-auto glass-master-container rounded-[30px] sm:rounded-[32px] p-4 sm:p-6">
            <div className="glass-panel rounded-3xl px-6 py-8 text-center text-xs font-medium text-[#52667D]">
              Memuat status pelacakan...
            </div>
          </div>
        </div>
      }
    >
      <TrackingContent params={params} />
    </Suspense>
  );
}

async function TrackingContent({ params }: PageProps) {
  const { token } = await params;

  // 1. Sanitize & Validate Token Format
  if (!token || typeof token !== "string" || token.trim().length < 32 || !/^[a-fA-F0-9]+$/.test(token.trim())) {
    return <TrackingNotFound />;
  }

  const rawToken = token.trim();
  const tokenHash = hashTrackingToken(rawToken);

  const adminClient = createAdminSupabaseClient();

  // 1b. Persistent Rate Limiting (30 requests/minute per client HMAC)
  const reqHeaders = await headers();
  const forwardedFor = reqHeaders.get("x-forwarded-for") || "";
  const ip = forwardedFor.split(",")[0].trim() || "127.0.0.1";
  const userAgent = reqHeaders.get("user-agent") || "unknown";
  const clientHmac = getClientHmac(ip, userAgent);
  const rateLimit = await checkRateLimitPersistent(adminClient, clientHmac, 30, 1);
  if (!rateLimit.success) {
    return <TrackingRateLimited resetSeconds={rateLimit.resetSeconds} />;
  }

  // 2. Lookup Submission by tracking_token_hash
  let submission: {
    id: string;
    public_code: string;
    recipient: string | null;
    message: string;
    status: string;
    moderation_status: string;
    created_at: string;
    updated_at: string;
    published_at: string | null;
  } | null = null;

  try {
    const { data, error } = await adminClient
      .from("submissions")
      .select("id, public_code, recipient, message, status, moderation_status, created_at, updated_at, published_at")
      .eq("tracking_token_hash", tokenHash)
      .maybeSingle();

    if (!error && data) {
      submission = data;
    }
  } catch (err) {
    console.error("Tracking lookup error:", err);
  }

  if (!submission) {
    return <TrackingNotFound />;
  }

  // 3. Fetch Slides
  let slides: Array<{ slideOrder: number; message: string }> = [];
  try {
    const { data: slideRows } = await adminClient
      .from("submission_slides")
      .select("slide_order, message")
      .eq("submission_id", submission.id)
      .order("slide_order", { ascending: true });

    if (slideRows && slideRows.length > 0) {
      slides = slideRows.map((s) => ({
        slideOrder: s.slide_order,
        message: s.message,
      }));
    }
  } catch {
    // Fallback to single message
  }

  if (slides.length === 0) {
    slides = [{ slideOrder: 1, message: submission.message }];
  }

  // 4. Fetch Reserved Slot (if any)
  let reservedSlot: { wib_date: string; slot_time: string; status: string } | null = null;
  try {
    const { data: slot } = await adminClient
      .from("publication_slots")
      .select("wib_date, slot_time, status")
      .eq("submission_id", submission.id)
      .neq("status", "cancelled")
      .maybeSingle();

    if (slot) reservedSlot = slot;
  } catch {
    // Optional table
  }

  // 5. Fetch Platform Deliveries (for live links)
  let instagramUrl: string | null = null;
  let threadsUrl: string | null = null;
  let latestDeliveryStatus: string | undefined = undefined;

  try {
    const { data: deliveries } = await adminClient
      .from("platform_deliveries")
      .select("platform, publication_type, status, permalink, published_at")
      .eq("submission_id", submission.id);

    if (deliveries) {
      for (const d of deliveries) {
        latestDeliveryStatus = d.status;
        if (d.platform === "instagram" && d.status === "published" && d.permalink) {
          instagramUrl = d.permalink;
        }
        if (d.platform === "threads" && d.status === "published" && d.permalink) {
          threadsUrl = d.permalink;
        }
      }
    }
  } catch {
    // Optional
  }

  // Also check publication_batches permalink if instagram delivery permalink was null
  if (!instagramUrl && submission.status === "published") {
    try {
      const { data: batchItem } = await adminClient
        .from("publication_items")
        .select("publication_batches(permalink, status)")
        .eq("submission_id", submission.id)
        .maybeSingle();

      const batch = batchItem?.publication_batches as { permalink?: string } | undefined;
      if (batch?.permalink) {
        instagramUrl = batch.permalink;
      }
    } catch {
      // Optional
    }
  }

  // 6. Resolve Tracking Status
  const currentStatus = resolveTrackingStatus({
    submissionStatus: submission.status,
    moderationStatus: submission.moderation_status,
    hasReservedSlot: Boolean(reservedSlot),
    deliveryStatus: latestDeliveryStatus,
  });

  const statusConfig = TRACKING_STATUS_CONFIG[currentStatus];

  // 7. Calculate Schedule Information
  const currentWibDateStr = getCurrentWibDateString();

  let schedule: TrackingDataProps["schedule"] = null;

  if (currentStatus === "published") {
    // No future schedule needed
    schedule = null;
  } else if (currentStatus === "rejected") {
    schedule = null;
  } else if (reservedSlot) {
    schedule = {
      isConfirmed: true,
      formattedScheduleWIB: formatWibSchedule(reservedSlot.wib_date, reservedSlot.slot_time, currentWibDateStr),
      explanation: "Slot penayangan telah dikonfirmasi resmi oleh scheduler otomatis Kampung Inggris Fess.",
    };
  } else {
    // Estimate
    try {
      const est = await estimatePublicationSchedule(submission.id);
      schedule = {
        isConfirmed: false,
        formattedScheduleWIB: est.formattedScheduleWIB,
        explanation: currentStatus === "delayed"
          ? "Penayangan sempat tertunda dan dijadwalkan ulang ke slot terdekat berikutnya."
          : est.explanation,
      };
    } catch {
      // Graceful fallback
    }
  }

  // Format created date in WIB
  const jakartaOffsetMs = 7 * 60 * 60 * 1000;
  const createdDate = new Date(submission.created_at);
  const createdWib = new Date(createdDate.getTime() + jakartaOffsetMs);
  const createdWibFormatted = `${createdWib.getUTCDate().toString().padStart(2, "0")}/${(createdWib.getUTCMonth() + 1).toString().padStart(2, "0")}/${createdWib.getUTCFullYear()} ${createdWib.getUTCHours().toString().padStart(2, "0")}:${createdWib.getUTCMinutes().toString().padStart(2, "0")} WIB`;

  const trackingData: TrackingDataProps = {
    publicCode: submission.public_code,
    recipient: submission.recipient,
    createdAt: submission.created_at,
    createdWibFormatted,
    slides,
    status: currentStatus,
    statusDetails: statusConfig,
    schedule,
    publishedLinks: currentStatus === "published" ? {
      instagramUrl,
      threadsUrl,
    } : null,
  };

  return <TrackingClient data={trackingData} />;
}

function TrackingNotFound() {
  return (
    <div className="liquid-bg-public min-h-dvh text-[#182637] flex flex-col justify-center items-center px-3 sm:px-5 py-4 sm:py-8">
      <div className="w-full max-w-[560px] mx-auto glass-master-container rounded-[30px] sm:rounded-[32px] p-3 sm:p-5 flex flex-col gap-4">
        <header className="w-full">
          <div className="glass-pill rounded-full px-4 h-14 flex items-center">
            <Link href="/" className="inline-flex items-center hover:opacity-90 transition-opacity">
              <BrandLogo size="md" />
            </Link>
          </div>
        </header>

        <main className="w-full">
          <div className="glass-panel-strong rounded-[28px] p-7 text-center space-y-4">
            <div className="w-12 h-12 bg-red-500/12 text-red-600 border border-red-500/20 rounded-full flex items-center justify-center mx-auto">
              <span className="text-xl font-bold">?</span>
            </div>
            <h1 className="text-lg font-bold text-[#182637]">
              Menfess Tidak Ditemukan
            </h1>
            <p className="text-xs text-[#52667D] leading-relaxed">
              Link pelacakan yang kamu buka tidak valid atau token rahasia tidak cocok dengan data apapun di sistem kami. Pastikan kamu membuka link lengkap yang didapatkan saat mengirim fess.
            </p>

            <div className="pt-2">
              <Link href="/">
                <Button variant="primary" size="md" className="w-full">
                  Kembali ke Beranda
                </Button>
              </Link>
            </div>
          </div>
        </main>

        <footer className="glass-pill rounded-3xl px-4 py-3 text-center text-[11px] text-[#52667D]">
          <p>Kampung Inggris Fess · Managed by Mr.BOB Kampung Inggris</p>
        </footer>
      </div>
    </div>
  );
}

function TrackingRateLimited({ resetSeconds }: { resetSeconds: number }) {
  return (
    <div className="liquid-bg-public min-h-dvh text-[#182637] flex flex-col justify-center items-center px-3 sm:px-5 py-4 sm:py-8">
      <div className="w-full max-w-[560px] mx-auto glass-master-container rounded-[30px] sm:rounded-[32px] p-3 sm:p-5 flex flex-col gap-4">
        <header className="w-full">
          <div className="glass-pill rounded-full px-4 h-14 flex items-center">
            <Link href="/" className="inline-flex items-center hover:opacity-90 transition-opacity">
              <BrandLogo size="md" />
            </Link>
          </div>
        </header>

        <main className="w-full">
          <div className="glass-panel-strong rounded-[28px] p-7 text-center space-y-4">
            <div className="w-12 h-12 bg-amber-500/12 text-amber-600 border border-amber-500/20 rounded-full flex items-center justify-center mx-auto">
              <span className="text-xl font-bold">!</span>
            </div>
            <h1 className="text-lg font-bold text-[#182637]">
              Terlalu Banyak Permintaan
            </h1>
            <p className="text-xs text-[#52667D] leading-relaxed">
              Mohon tunggu sekitar {resetSeconds} detik sebelum memuat ulang halaman pelacakan ini.
            </p>
          </div>
        </main>

        <footer className="glass-pill rounded-3xl px-4 py-3 text-center text-[11px] text-[#52667D]">
          <p>Kampung Inggris Fess · Managed by Mr.BOB Kampung Inggris</p>
        </footer>
      </div>
    </div>
  );
}
