import { CanonicalModerationMode, ModerationResult } from "./types";
import { PrivacyCheckResult } from "./privacy-filter";

export interface SmartAutoEvaluationInput {
  mode: CanonicalModerationMode;
  modResult: ModerationResult;
  privacyCheck: PrivacyCheckResult;
  allSlidesEvaluated: boolean;
  hasMedia: boolean;
  mediaSafetyPassed: boolean;
  mediaPrivacyBlocked?: boolean;
  priorAdminDecision?: boolean;
}

export interface SmartAutoEvaluationOutput {
  finalStatus: "approved" | "needs_review";
  moderationStatus:
    | "ai_approved"
    | "ai_needs_review"
    | "ai_rejected_recommended"
    | "ai_error"
    | "image_privacy_review"
    | "manual_review_queued";
  autoApproved: boolean;
  reason: string;
}

/**
 * Deterministic Smart Auto Moderation policy evaluator.
 *
 * Rules:
 * - Automatic approval ONLY when ALL 11 safety, completeness, privacy, and media checks pass.
 * - Never permanently auto-rejects; AI rejection recommendations route to needs_review.
 * - Any error, invalid structured output, missing slide evaluation, or privacy block routes to needs_review.
 */
export function evaluateSmartAutoPolicy(
  input: SmartAutoEvaluationInput
): SmartAutoEvaluationOutput {
  const {
    mode,
    modResult,
    privacyCheck,
    allSlidesEvaluated,
    hasMedia,
    mediaSafetyPassed,
    mediaPrivacyBlocked,
    priorAdminDecision,
  } = input;

  if (priorAdminDecision) {
    return {
      finalStatus: "needs_review",
      moderationStatus: "ai_needs_review",
      autoApproved: false,
      reason: "Prior administrator decision exists; automatic override is prohibited.",
    };
  }

  if (mode === "manual") {
    return {
      finalStatus: "needs_review",
      moderationStatus: "manual_review_queued",
      autoApproved: false,
      reason: "Mode moderasi manual aktif. Menunggu tinjauan admin.",
    };
  }

  if (mediaPrivacyBlocked) {
    return {
      finalStatus: "needs_review",
      moderationStatus: "image_privacy_review",
      autoApproved: false,
      reason: "Lampiran gambar memerlukan tinjauan privasi oleh admin.",
    };
  }

  if (
    modResult.category === "ai_error_fallback" ||
    modResult.category === "system_fallback" ||
    modResult.model_version === "local_fallback"
  ) {
    return {
      finalStatus: "needs_review",
      moderationStatus: "ai_error",
      autoApproved: false,
      reason: modResult.short_reason || "Evaluasi AI gagal atau tidak lengkap. Perlu tinjauan admin.",
    };
  }

  // Never auto-reject permanently; route AI rejection recommendations to needs_review
  if (modResult.decision === "rejected") {
    return {
      finalStatus: "needs_review",
      moderationStatus: "ai_rejected_recommended",
      autoApproved: false,
      reason: modResult.short_reason || "AI merekomendasikan penolakan. Menunggu konfirmasi admin.",
    };
  }

  const isStructuredValid = modResult.structured_valid !== false;
  const isLocalPrivacySafe = !privacyCheck.privacyFlagged && privacyCheck.canSendToGemini;
  const isMediaSafe = !hasMedia || mediaSafetyPassed;
  const hasNoFlags = Array.isArray(modResult.detected_flags) && modResult.detected_flags.length === 0;

  const canAutoApprove =
    mode === "smart_auto" &&
    modResult.decision === "approved" &&
    modResult.risk_level === "low" &&
    modResult.requires_human_review === false &&
    hasNoFlags &&
    isStructuredValid &&
    isLocalPrivacySafe &&
    allSlidesEvaluated &&
    isMediaSafe;

  if (canAutoApprove) {
    return {
      finalStatus: "approved",
      moderationStatus: "ai_approved",
      autoApproved: true,
      reason: modResult.short_reason || "Lolos Smart Auto Moderation (risiko rendah).",
    };
  }

  return {
    finalStatus: "needs_review",
    moderationStatus: "ai_needs_review",
    autoApproved: false,
    reason: modResult.short_reason || "Memerlukan tinjauan moderator manusia.",
  };
}
