import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { DistributedLockManager } from "@/lib/publishing/distributed-lock";
import { moderateContentWithGemini } from "./moderation-service";
import { inspectPrivacyAndLocalSafety } from "./privacy-filter";
import { screenSlideImagesLocally } from "./image-moderation";
import { evaluateSmartAutoPolicy } from "./smart-auto-policy";
import {
  CanonicalModerationMode,
  ModerationResult,
  normalizeModerationMode,
} from "./types";

const DEFAULT_DAILY_BUDGET = 50;

/**
 * Returns today's ISO date string in Asia/Jakarta timezone.
 */
function getTodayJakarta(): string {
  const now = new Date();
  const jakartaTime = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  return jakartaTime.toISOString().slice(0, 10);
}

/**
 * Retrieves AI Quota usage from system_logs and app_settings.
 */
export async function getAiQuotaUsage(): Promise<{
  requestsToday: number;
  successfulRequests: number;
  failedRequests: number;
  dailyBudget: number;
  lastModelUsed: string;
  lastRequestAt: string | null;
  lastError: string | null;
}> {
  const supabase = createAdminSupabaseClient();
  const today = getTodayJakarta();
  const startOfDay = new Date(`${today}T00:00:00+07:00`).toISOString();

  const { data: settings } = await supabase
    .from("app_settings")
    .select("*")
    .eq("id", "global")
    .single();

  const dailyBudget = (settings?.daily_ai_request_budget as number) || DEFAULT_DAILY_BUDGET;

  const { data: logs } = await supabase
    .from("system_logs")
    .select("*")
    .eq("event_type", "AI_MODERATION_REQUEST")
    .gte("created_at", startOfDay)
    .order("created_at", { ascending: false });

  const totalRequests = logs?.length || 0;
  const successfulRequests =
    logs?.filter((l) => (l.metadata as Record<string, unknown>)?.success === true).length || 0;
  const failedRequests = totalRequests - successfulRequests;
  const lastLog = logs?.[0];
  const lastMeta = (lastLog?.metadata as Record<string, unknown>) || {};

  return {
    requestsToday: totalRequests,
    successfulRequests,
    failedRequests,
    dailyBudget,
    lastModelUsed: (lastMeta.model as string) || process.env.GEMINI_MODEL || "gemini-2.5-flash-lite",
    lastRequestAt: lastLog?.created_at || null,
    lastError: (lastMeta.error as string) || null,
  };
}

/**
 * Atomically reserves 1 slot from the daily Gemini API request budget
 * under a short distributed lock so concurrent workers cannot exceed dailyBudget.
 */
async function reserveDailyAiBudgetSlot(
  submissionId: string,
  dailyBudget: number
): Promise<{ reserved: boolean; logId?: string; requestsToday: number }> {
  const supabase = createAdminSupabaseClient();
  const workerId = DistributedLockManager.getWorkerId();
  const lock = await DistributedLockManager.acquireLock("lock:ai_budget_reservation", 15, workerId);

  if (!lock.acquired) {
    // Fallback check without lock; if busy, fail closed to prevent exceeding budget
    const quota = await getAiQuotaUsage();
    return { reserved: false, requestsToday: quota.requestsToday };
  }

  try {
    const quota = await getAiQuotaUsage();
    if (quota.requestsToday >= dailyBudget) {
      return { reserved: false, requestsToday: quota.requestsToday };
    }

    const { data: inserted, error } = await supabase
      .from("system_logs")
      .insert({
        event_type: "AI_MODERATION_REQUEST",
        severity: "info",
        metadata: {
          submission_id: submissionId,
          reserved: true,
          success: false,
          model: process.env.GEMINI_MODEL || "gemini-2.5-flash-lite",
        },
      })
      .select("id")
      .single();

    if (error || !inserted) {
      return { reserved: false, requestsToday: quota.requestsToday };
    }

    return {
      reserved: true,
      logId: inserted.id,
      requestsToday: quota.requestsToday + 1,
    };
  } finally {
    await DistributedLockManager.releaseLock("lock:ai_budget_reservation", workerId, lock.fencingToken);
  }
}

/**
 * Formats a concise, structured Indonesian moderation reason for Admin Inbox.
 */
function formatModerationNote(
  modResult: ModerationResult,
  overrideStatus?: string
): string {
  const slidePart = modResult.affected_slide ? ` · Slide ${modResult.affected_slide}` : "";
  const label = overrideStatus
    ? overrideStatus
    : modResult.decision === "rejected"
    ? "AI REJECT RECOMMENDED"
    : `AI ${modResult.decision.toUpperCase()}`;
  return `[${label} | ${modResult.category} | Risiko: ${modResult.risk_level}${slidePart}] ${modResult.short_reason} (${modResult.model_version})`;
}

/**
 * Processes a single submission for moderation.
 * Concurrency-safe: only transitions if current status is 'pending' and moderation_status is 'unreviewed'.
 */
export async function processSubmissionModeration(
  submissionId: string
): Promise<{ success: boolean; result?: ModerationResult; error?: string }> {
  const supabase = createAdminSupabaseClient();

  // 1. Fetch submission and check eligibility
  const { data: sub, error: subErr } = await supabase
    .from("submissions")
    .select("*, media_assets(*)")
    .eq("id", submissionId)
    .single();

  if (subErr || !sub) {
    return { success: false, error: "Submission not found." };
  }

  // Idempotency: If already moderated by human or completed, do not overwrite
  if (sub.moderation_status !== "unreviewed" || sub.status !== "pending") {
    return {
      success: true,
      error: `Submission is already in status '${sub.status}' (${sub.moderation_status}).`,
    };
  }

  // 2. Fetch app_settings for canonical moderation_mode and daily budget
  const { data: settings } = await supabase
    .from("app_settings")
    .select("*")
    .eq("id", "global")
    .single();

  const mode: CanonicalModerationMode = normalizeModerationMode(settings?.moderation_mode);
  const dailyBudget: number = (settings?.daily_ai_request_budget as number) || DEFAULT_DAILY_BUDGET;

  // If mode is manual, route immediately to needs_review without calling Gemini
  if (mode === "manual") {
    await supabase
      .from("submissions")
      .update({
        status: "needs_review",
        moderation_status: "manual_review_queued",
        moderation_reason: "Mode moderasi manual aktif. Menunggu tinjauan admin.",
        updated_at: new Date().toISOString(),
      })
      .eq("id", sub.id)
      .eq("moderation_status", "unreviewed");

    await supabase.from("moderation_logs").insert({
      submission_id: sub.id,
      previous_status: "pending",
      new_status: "needs_review",
      moderation_reason: "Mode moderasi manual aktif.",
      decision_source: "manual_policy",
    });

    return {
      success: true,
      result: {
        decision: "needs_review",
        risk_level: "low",
        category: "manual_mode",
        reason_code: "manual_policy_active",
        short_reason: "Mode moderasi manual aktif. Menunggu tinjauan admin.",
        detected_flags: [],
        requires_human_review: true,
        structured_valid: true,
        model_version: "manual_mode",
      },
    };
  }

  // 3. Atomically claim submission to prevent concurrent workers
  const { data: claimed, error: claimErr } = await supabase
    .from("submissions")
    .update({
      moderation_status: "in_review",
      updated_at: new Date().toISOString(),
    })
    .eq("id", sub.id)
    .eq("status", "pending")
    .eq("moderation_status", "unreviewed")
    .select()
    .single();

  if (claimErr || !claimed) {
    return { success: false, error: "Submission already claimed by another worker or moderator." };
  }

  // 4. Fetch all slides & media attachments
  const { data: slides } = await supabase
    .from("submission_slides")
    .select("*")
    .eq("submission_id", sub.id)
    .order("slide_order", { ascending: true });

  const orderedSlides =
    slides && slides.length > 0
      ? slides
      : [{ id: "legacy-slide-1", slide_order: 1, message: sub.message }];

  const slideTexts = orderedSlides.map((s) => s.message);
  const fullMessageContext = slideTexts.join("\n---\n");

  const mediaRecords = Array.isArray(sub.media_assets)
    ? sub.media_assets.filter((m: { status?: string; deleted_at?: string | null }) => m.status !== "deleted" && !m.deleted_at)
    : [];
  const hasMedia = mediaRecords.length > 0;

  // 5. Local privacy & image screening (zero Gemini quota spent if locally blocked)
  const privacyCheck = inspectPrivacyAndLocalSafety(fullMessageContext, sub.recipient, hasMedia);
  const imageScreening = hasMedia
    ? await screenSlideImagesLocally(supabase, {
        submissionId: sub.id,
        slides: orderedSlides.map((s) => ({ id: s.id, slide_order: s.slide_order })),
        mediaAssets: mediaRecords,
      })
    : {
        allValid: true,
        hasMedia: false,
        externalModerationAllowed: false,
        preparedImages: [],
      };

  // Short-circuit locally if PII/acute crisis OR media privacy gate blocks external AI
  if (privacyCheck.privacyFlagged) {
    const localResult: ModerationResult = {
      decision: "rejected",
      risk_level: "high",
      category: "privacy_gatekeeper",
      reason_code: "privacy_pii_detected",
      short_reason: privacyCheck.reason || "Terdeteksi data pribadi/sensitif. Perlu tinjauan admin.",
      detected_flags: ["personal_information"],
      requires_human_review: true,
      structured_valid: true,
      model_version: "local_privacy_filter",
    };

    const policy = evaluateSmartAutoPolicy({
      mode,
      modResult: localResult,
      privacyCheck,
      allSlidesEvaluated: true,
      hasMedia,
      mediaSafetyPassed: false,
    });

    const note = formatModerationNote(localResult, "PRIVACY REVIEW");
    await supabase
      .from("submissions")
      .update({
        status: policy.finalStatus,
        moderation_status: policy.moderationStatus,
        moderation_reason: note,
        updated_at: new Date().toISOString(),
      })
      .eq("id", sub.id)
      .eq("moderation_status", "in_review");

    await supabase.from("moderation_logs").insert({
      submission_id: sub.id,
      previous_status: "pending",
      new_status: policy.finalStatus,
      moderation_reason: note,
      decision_source: "local_privacy_filter",
    });

    return { success: true, result: localResult };
  }

  if (hasMedia && (!imageScreening.allValid || !imageScreening.externalModerationAllowed)) {
    const imgReason =
      imageScreening.errorReason ||
      "Lampiran foto memerlukan tinjauan privasi manusia (moderasi gambar eksternal dinonaktifkan).";
    const imgResult: ModerationResult = {
      decision: "needs_review",
      risk_level: "medium",
      category: "image_privacy_review",
      reason_code: imageScreening.allValid ? "external_image_moderation_disabled" : "local_image_validation_failed",
      short_reason: imgReason.slice(0, 160),
      detected_flags: ["unclear_context"],
      requires_human_review: true,
      affected_slide: imageScreening.errorSlide || 1,
      structured_valid: true,
      model_version: "local_image_gatekeeper",
    };

    const policy = evaluateSmartAutoPolicy({
      mode,
      modResult: imgResult,
      privacyCheck,
      allSlidesEvaluated: true,
      hasMedia: true,
      mediaSafetyPassed: false,
      mediaPrivacyBlocked: true,
    });

    const note = formatModerationNote(imgResult, "IMAGE PRIVACY REVIEW");
    await supabase
      .from("submissions")
      .update({
        status: policy.finalStatus,
        moderation_status: policy.moderationStatus,
        moderation_reason: note,
        updated_at: new Date().toISOString(),
      })
      .eq("id", sub.id)
      .eq("moderation_status", "in_review");

    await supabase.from("moderation_logs").insert({
      submission_id: sub.id,
      previous_status: "pending",
      new_status: policy.finalStatus,
      moderation_reason: note,
      decision_source: "local_image_gatekeeper",
    });

    return { success: true, result: imgResult };
  }

  // 6. Atomically reserve 1 Gemini API request from the 50/day budget
  const budgetReservation = await reserveDailyAiBudgetSlot(sub.id, dailyBudget);
  if (!budgetReservation.reserved) {
    const exhaustionReason = `Kuota AI harian (${dailyBudget} request/hari) habis. Dialihkan ke tinjauan manual.`;
    await supabase
      .from("submissions")
      .update({
        status: "needs_review",
        moderation_status: "budget_exhausted_manual",
        moderation_reason: exhaustionReason,
        updated_at: new Date().toISOString(),
      })
      .eq("id", sub.id)
      .eq("moderation_status", "in_review");

    await supabase.from("system_logs").insert({
      event_type: "AI_MODERATION_BUDGET_EXHAUSTED",
      severity: "warning",
      metadata: {
        submission_id: sub.id,
        requestsToday: budgetReservation.requestsToday,
        dailyBudget,
      },
    });

    return {
      success: true,
      result: {
        decision: "needs_review",
        risk_level: "low",
        category: "budget_limit",
        reason_code: "daily_ai_budget_exhausted",
        short_reason: exhaustionReason,
        detected_flags: [],
        requires_human_review: true,
        structured_valid: true,
        model_version: "budget_gatekeeper",
      },
    };
  }

  // 7. Execute single Gemini Moderation request (covers all slides + permitted sanitized media)
  const startTime = Date.now();
  const modResult = await moderateContentWithGemini({
    message: fullMessageContext,
    recipient: sub.recipient,
    hasMedia,
    slideTexts,
    mediaParts: imageScreening.preparedImages,
    allowExternalMediaModeration: imageScreening.externalModerationAllowed,
  });
  const durationMs = Date.now() - startTime;

  const mediaSafetyPassed =
    !hasMedia ||
    (imageScreening.allValid &&
      imageScreening.externalModerationAllowed &&
      modResult.structured_valid === true &&
      modResult.decision === "approved" &&
      modResult.detected_flags.length === 0);

  const policy = evaluateSmartAutoPolicy({
    mode,
    modResult,
    privacyCheck,
    allSlidesEvaluated: slideTexts.length === orderedSlides.length,
    hasMedia,
    mediaSafetyPassed,
  });

  const moderationNote = formatModerationNote(
    modResult,
    policy.moderationStatus === "ai_error" ? "AI ERROR" : undefined
  );

  // 8. Atomically update submission status (only if still holding 'in_review' lease)
  const { data: updatedSub, error: updateErr } = await supabase
    .from("submissions")
    .update({
      status: policy.finalStatus,
      moderation_status: policy.moderationStatus,
      moderation_reason: moderationNote,
      updated_at: new Date().toISOString(),
    })
    .eq("id", sub.id)
    .eq("moderation_status", "in_review")
    .select()
    .single();

  if (updateErr || !updatedSub) {
    console.warn(`[Moderation] Admin manual intervention detected for ${sub.id}. Discarding AI overwrite.`);
    return { success: true, error: "Admin manually moderated submission during processing. Kept admin decision." };
  }

  // 9. Record Moderation Audit Log
  await supabase.from("moderation_logs").insert({
    submission_id: sub.id,
    previous_status: "pending",
    new_status: policy.finalStatus,
    moderation_reason: moderationNote,
    decision_source: `gemini_${mode}`,
  });

  // 10. Update reserved AI Quota Usage log in system_logs
  if (budgetReservation.logId) {
    await supabase
      .from("system_logs")
      .update({
        severity: modResult.decision === "rejected" || modResult.category === "ai_error_fallback" ? "warning" : "info",
        metadata: {
          submission_id: sub.id,
          reserved: false,
          success: modResult.category !== "ai_error_fallback" && modResult.category !== "system_fallback",
          model: modResult.model_version,
          decision: modResult.decision,
          risk_level: modResult.risk_level,
          category: modResult.category,
          reason_code: modResult.reason_code,
          detected_flags: modResult.detected_flags,
          affected_slide: modResult.affected_slide || null,
          durationMs,
          promptTokens: modResult.tokens_used?.prompt_tokens || 0,
          candidateTokens: modResult.tokens_used?.candidate_tokens || 0,
          error: modResult.category === "ai_error_fallback" ? modResult.short_reason : null,
        },
      })
      .eq("id", budgetReservation.logId);
  }

  return { success: true, result: modResult };
}

/**
 * Worker: Claims and processes pending submissions in batch.
 */
export async function runPendingModerationWorker(maxJobs: number = 5): Promise<{
  processed: number;
  results: Array<{ id: string; success: boolean }>;
}> {
  const supabase = createAdminSupabaseClient();

  const { data: pendingList } = await supabase
    .from("submissions")
    .select("id")
    .eq("status", "pending")
    .eq("moderation_status", "unreviewed")
    .order("created_at", { ascending: true })
    .limit(maxJobs);

  if (!pendingList || pendingList.length === 0) {
    return { processed: 0, results: [] };
  }

  const results: Array<{ id: string; success: boolean }> = [];

  for (const item of pendingList) {
    const res = await processSubmissionModeration(item.id);
    results.push({ id: item.id, success: res.success });
  }

  return {
    processed: results.length,
    results,
  };
}
