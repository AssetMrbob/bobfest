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
    badgeLabel: "Sedang diperiksa",
    headline: "Fess kamu sedang diperiksa",
    description: "Cerita kamu sudah masuk dan sedang dicek agar sesuai dengan aturan komunitas.",
    stepIndex: 0,
  },
  under_review: {
    status: "under_review",
    badgeLabel: "Sedang diperiksa",
    headline: "Fess kamu sedang diperiksa",
    description: "Cerita kamu sedang dalam tahap pengecekan sebelum dijadwalkan tayang.",
    stepIndex: 1,
  },
  approved: {
    status: "approved",
    badgeLabel: "Disetujui",
    headline: "Fess kamu disetujui",
    description: "Cerita kamu sudah lolos pemeriksaan dan sedang menunggu giliran jadwal tayang.",
    stepIndex: 2,
  },
  scheduled: {
    status: "scheduled",
    badgeLabel: "Dijadwalkan tayang",
    headline: "Fess kamu sudah dijadwalkan",
    description: "Cerita kamu sudah mendapatkan jadwal tayang dan siap dipublikasikan.",
    stepIndex: 3,
  },
  published: {
    status: "published",
    badgeLabel: "Sudah tayang",
    headline: "Fess kamu sudah tayang!",
    description: "Cerita kamu sudah terbit di media sosial Kampung Inggris Fess.",
    stepIndex: 4,
  },
  rejected: {
    status: "rejected",
    badgeLabel: "Belum bisa ditayangkan",
    headline: "Fess belum bisa ditayangkan",
    description: "Maaf, cerita kamu belum memenuhi aturan komunitas atau mengandung informasi pribadi yang dilarang.",
    stepIndex: 1,
    isTerminalFailure: true,
  },
  delayed: {
    status: "delayed",
    badgeLabel: "Jadwal tayang berubah",
    headline: "Jadwal tayang sedang disesuaikan",
    description: "Penayangan sempat tertunda dan akan dijadwalkan ke slot berikutnya.",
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
