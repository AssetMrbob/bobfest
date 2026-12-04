import crypto from "crypto";

export type FessTrackingStatus =
  | "received"
  | "under_review"
  | "approved"
  | "scheduled"
  | "published"
  | "rejected"
  | "delayed";

export interface TrackingStatusDetails {
  status: FessTrackingStatus;
  badgeLabel: string;
  headline: string;
  description: string;
  stepIndex: number; // 0 to 4 (Received -> Under Review -> Approved -> Scheduled -> Published)
  isTerminalFailure?: boolean;
}

export const TRACKING_STATUS_CONFIG: Record<FessTrackingStatus, TrackingStatusDetails> = {
  received: {
    status: "received",
    badgeLabel: "Diterima",
    headline: "Cerita Berhasil Diterima",
    description: "Cerita kamu sudah masuk ke sistem dan sedang menunggu antrean moderasi privasi dan konten.",
    stepIndex: 0,
  },
  under_review: {
    status: "under_review",
    badgeLabel: "Sedang Ditinjau",
    headline: "Sedang Dalam Proses Moderasi",
    description: "Cerita kamu sedang ditinjau agar mematuhi panduan komunitas Kampung Inggris Fess.",
    stepIndex: 1,
  },
  approved: {
    status: "approved",
    badgeLabel: "Disetujui",
    headline: "Lolos Moderasi & Masuk Antrean",
    description: "Cerita kamu telah disetujui dan berada di antrean prioritas untuk reservasi slot jadwal tayang.",
    stepIndex: 2,
  },
  scheduled: {
    status: "scheduled",
    badgeLabel: "Terjadwal",
    headline: "Slot Publikasi Telah Dipesan",
    description: "Cerita kamu telah mendapatkan slot penayangan resmi dan aset publikasi sedang dipersiapkan.",
    stepIndex: 3,
  },
  published: {
    status: "published",
    badgeLabel: "Tayang",
    headline: "Sudah Tayang di Media Sosial",
    description: "Cerita kamu telah resmi dipublikasikan di Instagram dan Threads!",
    stepIndex: 4,
  },
  rejected: {
    status: "rejected",
    badgeLabel: "Ditolak",
    headline: "Tidak Memenuhi Panduan",
    description: "Mohon maaf, cerita kamu tidak lolos moderasi karena mengandung informasi kontak/PII, kata sensitif, atau melanggar panduan komunitas.",
    stepIndex: 1,
    isTerminalFailure: true,
  },
  delayed: {
    status: "delayed",
    badgeLabel: "Publikasi Tertunda",
    headline: "Jadwal Tayang Disesuaikan",
    description: "Proses publikasi sedang mengalami penyesuaian jadwal atau retry otomatis. Cerita kamu tetap aman di antrean.",
    stepIndex: 3,
  },
};

/**
 * Generates a cryptographically secure 32-byte tracking token (64 hex characters).
 */
export function generateTrackingToken(): string {
  return crypto.randomBytes(32).toString("hex");
}

/**
 * Computes SHA-256 hash of a tracking token for secure database persistence and lookup.
 */
export function hashTrackingToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken.trim()).digest("hex");
}

/**
 * Performs a constant-time comparison to verify a tracking token hash.
 */
export function verifyTrackingToken(rawToken: string, storedHash: string): boolean {
  try {
    const computedHash = hashTrackingToken(rawToken);
    const bufA = Buffer.from(computedHash, "utf8");
    const bufB = Buffer.from(storedHash, "utf8");
    if (bufA.length !== bufB.length) {
      crypto.timingSafeEqual(bufA, bufA);
      return false;
    }
    return crypto.timingSafeEqual(bufA, bufB);
  } catch {
    return false;
  }
}

/**
 * Resolves a submission's current user-facing tracking status from database entities.
 */
export function resolveTrackingStatus(params: {
  submissionStatus: string;
  moderationStatus?: string;
  hasReservedSlot?: boolean;
  batchStatus?: string;
  deliveryStatus?: string;
}): FessTrackingStatus {
  const { submissionStatus, moderationStatus, hasReservedSlot, batchStatus, deliveryStatus } = params;

  // 1. Terminal Rejection
  if (submissionStatus === "rejected") {
    return "rejected";
  }

  // 2. Published
  if (submissionStatus === "published" || batchStatus === "published" || deliveryStatus === "published") {
    return "published";
  }

  // 3. Delayed / Retrying
  if (
    deliveryStatus === "retry_pending" ||
    deliveryStatus === "unknown_outcome" ||
    (batchStatus === "failed" && submissionStatus !== "rejected") ||
    submissionStatus === "failed"
  ) {
    return "delayed";
  }

  // 4. Scheduled (Slot atomically reserved or actively queued in publication batch)
  if (hasReservedSlot || submissionStatus === "queued" || batchStatus === "scheduled" || batchStatus === "publishing") {
    return "scheduled";
  }

  // 5. Approved (Awaiting slot assignment)
  if (submissionStatus === "approved") {
    return "approved";
  }

  // 6. Under Review
  if (
    submissionStatus === "needs_review" ||
    moderationStatus === "flagged" ||
    moderationStatus === "processing"
  ) {
    return "under_review";
  }

  // 7. Received (Default initial state)
  return "received";
}
