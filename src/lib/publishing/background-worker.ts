import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { DistributedLockManager } from "./distributed-lock";
import { evaluatePublicationSlot, isSlotTaken, reservePublicationSlot } from "./slot-manager";
import { selectNextEligibleSubmission } from "./queue-selector";
import { getInstagramPublishingQuota } from "@/lib/instagram/instagram-service";
import { executeMultiPlatformPublishing } from "./multi-platform-orchestrator";
import { generateAndPersistPublicationAssets } from "@/lib/rendering/publication-asset-generator";
import { performTokenHealthAndRefresh } from "./token-maintenance";
import { performStorageMaintenance } from "./storage-maintenance";
import { recoverStaleJobs } from "./stale-job-recovery";
import { notifyReviewByEmail } from "@/lib/notifications/review-email";
import { processSubmissionModeration } from "@/lib/gemini/moderation-worker";
import { runAutomatedModerationBatch } from "@/lib/gemini/automated-moderation-runner";
import { normalizeModerationMode } from "@/lib/gemini/types";
import { Json } from "@/lib/supabase/types";

export interface WorkerExecutionOptions {
  triggerSource?: "cron" | "manual" | "diagnostic" | "storage_maintenance" | "token_maintenance" | "publish_slot";
  forceRunSlot?: boolean;
  dryRun?: boolean;
}

export interface WorkerExecutionSummary {
  workerId: string;
  executionTime: string;
  durationMs: number;
  automationEnabled: boolean;
  moderationMode: string;
  slotEvaluation: {
    isPublicationWindow: boolean;
    activeSlotTime: string | null;
    wibDate: string;
    nextSlotTime: string;
  };
  actionsTaken: {
    staleJobsRecovered: number;
    moderationJobsProcessed: number;
    tokensChecked: boolean;
    storageMaintenanceRun: boolean;
    submissionsConsidered: number;
    batchCreated: boolean;
    batchId?: string;
    publishingResult?: unknown;
    instagramQuota?: { used: number; total: number } | null;
  };
  status: "success" | "skipped_disabled" | "locked" | "error";
  message: string;
}

/**
 * Main Background Worker Engine.
 * Executed every 5 minutes by Supabase Cron / worker endpoint.
 *
 * Safety & Reliability Rules:
 * 1. Global Deployment Safety Gate & Database Master Automation Gate.
 * 2. Fail closed unless both are enabled (except read-only diagnostic mode).
 * 3. Atomic publication slot reservations (every 30 minutes, 24 hours a day WIB).
 * 4. Distributed lock to prevent parallel worker collisions.
 * 5. Bounded, resumable steps.
 * 6. Structured heartbeat persistence in `scheduler_health`.
 * 7. Maintenance jobs dispatched independently without triggering publication.
 */
export async function runBackgroundWorker(
  options: WorkerExecutionOptions = {}
): Promise<WorkerExecutionSummary> {
  const startTime = Date.now();
  const workerId = DistributedLockManager.getWorkerId();
  const adminClient = createAdminSupabaseClient();

  // 1. Fetch current app_settings
  const { data: settings } = await adminClient
    .from("app_settings")
    .select("*")
    .eq("id", "global")
    .maybeSingle();

  const isMasterAutomationEnabled = settings?.master_automation_enabled === true;
  const isAutoPublishEnabled = settings?.auto_publish_enabled === true;
  const isAutomationEnabled = isMasterAutomationEnabled && isAutoPublishEnabled;
  const moderationMode = normalizeModerationMode(settings?.moderation_mode);
  const catchupMinutes = settings?.catchup_window_minutes || 30;

  // 2. Evaluate current WIB slot
  const slotEval = evaluatePublicationSlot(new Date(), catchupMinutes);

  const summary: WorkerExecutionSummary = {
    workerId,
    executionTime: new Date().toISOString(),
    durationMs: 0,
    automationEnabled: isAutomationEnabled,
    moderationMode,
    slotEvaluation: {
      isPublicationWindow: slotEval.isPublicationWindow,
      activeSlotTime: slotEval.activeSlotTime,
      wibDate: slotEval.currentWibDate,
      nextSlotTime: `${slotEval.nextSlotDate} ${slotEval.nextSlotTime} WIB`,
    },
    actionsTaken: {
      staleJobsRecovered: 0,
      moderationJobsProcessed: 0,
      tokensChecked: false,
      storageMaintenanceRun: false,
      submissionsConsidered: 0,
      batchCreated: false,
    },
    status: "success",
    message: "Worker executed successfully.",
  };

  // Safe read-only diagnostic execution
  if (options.triggerSource === "diagnostic") {
    summary.durationMs = Date.now() - startTime;
    summary.message = "Diagnostic dry-run inspection complete.";
    return summary;
  }

  // Independent Storage Maintenance Execution (single authoritative lock inside performStorageMaintenance)
  if (options.triggerSource === "storage_maintenance") {
    if (options.dryRun) {
      summary.durationMs = Date.now() - startTime;
      summary.message = "Dry-run complete (no storage maintenance mutations).";
      return summary;
    }
    try {
      const maintReport = await performStorageMaintenance();
      if (maintReport.skippedDueToLock) {
        summary.status = "locked";
        summary.actionsTaken.storageMaintenanceRun = false;
        summary.message = "Storage maintenance skipped: another worker holds the active lock:storage_maintenance lease.";
      } else {
        summary.actionsTaken.storageMaintenanceRun = true;
        summary.message = `Storage maintenance executed independently (reconciled ${maintReport.reconciledStoredBytes} bytes, status: ${maintReport.status}).`;
      }
    } catch (maintErr) {
      summary.status = "error";
      summary.actionsTaken.storageMaintenanceRun = false;
      summary.message = `Storage maintenance error: ${(maintErr as Error).message}`;
    } finally {
      summary.durationMs = Date.now() - startTime;
      if (summary.status !== "locked") {
        await updateSchedulerHeartbeat(adminClient, summary);
      }
    }
    return summary;
  }

  // Independent Token Health and Refresh Execution
  if (options.triggerSource === "token_maintenance") {
    if (options.dryRun) {
      summary.durationMs = Date.now() - startTime;
      summary.message = "Dry-run complete (no token maintenance mutations).";
      return summary;
    }
    const tokenLock = await DistributedLockManager.acquireLock("lock:token_maintenance", 120, workerId);
    if (!tokenLock.acquired) {
      summary.status = "locked";
      summary.message = `Token maintenance skipped: another worker (${tokenLock.ownerId}) holds the active lease.`;
      summary.durationMs = Date.now() - startTime;
      return summary;
    }
    try {
      await performTokenHealthAndRefresh();
      summary.actionsTaken.tokensChecked = true;
      summary.message = "Token health check and refresh executed independently.";
    } catch (tokErr) {
      summary.status = "error";
      summary.message = `Token maintenance error: ${(tokErr as Error).message}`;
    } finally {
      summary.durationMs = Date.now() - startTime;
      await updateSchedulerHeartbeat(adminClient, summary);
      await DistributedLockManager.releaseLock("lock:token_maintenance", workerId, tokenLock.fencingToken);
    }
    return summary;
  }

  // Run durable background moderation independently of publication automation (skipped in dry-run)
  if (!options.dryRun) {
    const modLock = await DistributedLockManager.acquireLock("lock:moderation_worker", 120, workerId);
    if (modLock.acquired) {
      try {
        summary.actionsTaken.moderationJobsProcessed = await processDurableModerationQueue(
          adminClient,
          workerId,
          5
        );
        // Di dalam kunci yang sama supaya email tidak terkirim dobel
        await notifyReviewByEmail();
      } finally {
        await DistributedLockManager.releaseLock("lock:moderation_worker", workerId, modLock.fencingToken);
      }
    }
  }

  // Diagnostic / Dry-run safety: Never mutate storage, stale jobs, heartbeats, batches, or slots
  if (options.dryRun) {
    if (!isAutomationEnabled) {
      summary.status = "skipped_disabled";
      summary.message = "Dry-run complete (automation disabled, no database mutations).";
      summary.durationMs = Date.now() - startTime;
      return summary;
    }
    const selection = await selectNextEligibleSubmission(1);
    summary.actionsTaken.submissionsConsidered = selection.totalEligible;
    summary.message = `Dry-run complete (no database mutations). Eligible approved submissions: ${selection.totalEligible}.`;
    summary.durationMs = Date.now() - startTime;
    return summary;
  }

  // Master automation & auto-publish gate: No force-run option may bypass either gate
  if (!isAutomationEnabled) {
    summary.status = "skipped_disabled";
    summary.message = !isMasterAutomationEnabled
      ? "Master automation is currently disabled in admin settings. No publishing performed."
      : "Auto-publishing is currently disabled in admin settings (auto_publish_enabled=false). No publishing performed.";

    // Still perform safe stale job recovery
    const staleRep = await recoverStaleJobs();
    summary.actionsTaken.staleJobsRecovered =
      staleRep.recoveredPlatformDeliveries + staleRep.recoveredQueueJobs;

    summary.durationMs = Date.now() - startTime;
    await updateSchedulerHeartbeat(adminClient, summary);
    return summary;
  }

  // 3. Acquire Distributed Worker Lock for 240 seconds
  const lock = await DistributedLockManager.acquireLock("lock:main_worker", 240, workerId);
  if (!lock.acquired) {
    summary.status = "locked";
    summary.message = `Worker skipped: another worker (${lock.ownerId}) holds the active lease.`;
    summary.durationMs = Date.now() - startTime;
    return summary;
  }

  try {
    // Step A: Stale Job Recovery
    const staleRep = await recoverStaleJobs();
    summary.actionsTaken.staleJobsRecovered =
      staleRep.recoveredPlatformDeliveries + staleRep.recoveredQueueJobs;

    // Step B: Scheduled Maintenance checks
    // Daily Storage Maintenance (runs if WIB hour is 03 or if explicitly triggered via manual)
    const jakartaHours = new Date(Date.now() + 7 * 60 * 60 * 1000).getUTCHours();
    if (options.triggerSource === "manual" && jakartaHours === 3) {
      const maintReport = await performStorageMaintenance();
      summary.actionsTaken.storageMaintenanceRun = !maintReport.skippedDueToLock;
    }

    // Daily Token Health (runs if WIB hour is 04 or if explicitly triggered via manual)
    if (options.triggerSource === "manual" && jakartaHours === 4) {
      await performTokenHealthAndRefresh();
      summary.actionsTaken.tokensChecked = true;
    }

    // Step C: Process Retry-Pending Platform Deliveries first
    const { data: retryDeliveries } = await adminClient
      .from("platform_deliveries")
      .select("batch_id")
      .eq("status", "retry_pending")
      .lte("next_retry_at", new Date().toISOString())
      .limit(1);

    if (retryDeliveries && retryDeliveries.length > 0) {
      const retryBatchId = retryDeliveries[0].batch_id;
      const pubResult = await executeMultiPlatformPublishing({
        batchId: retryBatchId,
        dryRun: options.dryRun,
      });
      summary.actionsTaken.publishingResult = pubResult;
      summary.message = `Resumed pending retry delivery for batch ${retryBatchId}.`;
      summary.durationMs = Date.now() - startTime;
      await updateSchedulerHeartbeat(adminClient, summary);
      return summary;
    }

    // Step D: Evaluate Publication Window
    // Only start new Menfess publication if currently in an authorized slot window
    if (!slotEval.isPublicationWindow && !options.forceRunSlot) {
      summary.message = `Current time is outside publication window (Slots: every 30 minutes WIB, Catch-up: ${catchupMinutes}m). Next slot: ${summary.slotEvaluation.nextSlotTime}`;
      summary.durationMs = Date.now() - startTime;
      await updateSchedulerHeartbeat(adminClient, summary);
      return summary;
    }

    const currentSlotTime = slotEval.currentSlot;

    // Step E0: Process existing manually reserved batches that are due (status = 'scheduled', scheduled_time <= now)
    const { data: dueReservedBatches } = await adminClient
      .from("publication_batches")
      .select("id, submission_id, feed_asset_paths")
      .eq("status", "scheduled")
      .lte("scheduled_time", new Date().toISOString())
      .order("scheduled_time", { ascending: true })
      .limit(1);

    if (dueReservedBatches && dueReservedBatches.length > 0) {
      const reservedBatch = dueReservedBatches[0];
      summary.actionsTaken.batchId = reservedBatch.id;

      // Ensure assets exist before publishing
      if (reservedBatch.submission_id && (!reservedBatch.feed_asset_paths || reservedBatch.feed_asset_paths.length === 0)) {
        const assetGenResult = await generateAndPersistPublicationAssets({
          submissionId: reservedBatch.submission_id,
          batchId: reservedBatch.id,
        });
        if (!assetGenResult.success) {
          await adminClient
            .from("publication_batches")
            .update({ status: "failed" })
            .eq("id", reservedBatch.id);
          summary.status = "error";
          summary.message = `Asset generation held for reserved batch ${reservedBatch.id}: ${assetGenResult.validationError || assetGenResult.error}`;
          summary.durationMs = Date.now() - startTime;
          await updateSchedulerHeartbeat(adminClient, summary);
          return summary;
        }
      }

      const pubResult = await executeMultiPlatformPublishing({
        batchId: reservedBatch.id,
        dryRun: options.dryRun,
      });

      summary.actionsTaken.publishingResult = pubResult;
      summary.message = `Processed due reserved batch ${reservedBatch.id} (${pubResult.overallStatus}).`;
      summary.durationMs = Date.now() - startTime;
      await updateSchedulerHeartbeat(adminClient, summary);
      return summary;
    }

    // Slot jam ini sudah terpakai: berhenti di sini supaya tidak membuat batch yang langsung dibatalkan
    if (await isSlotTaken(slotEval.currentWibDate, currentSlotTime)) {
      summary.message = `Publication slot ${currentSlotTime} WIB is already used. Next slot: ${summary.slotEvaluation.nextSlotTime}`;
      summary.durationMs = Date.now() - startTime;
      await updateSchedulerHeartbeat(adminClient, summary);
      return summary;
    }

    // Jatah harian Instagram habis: fess tetap di antrean sampai ada jatah lagi
    const quota = await getInstagramPublishingQuota();
    summary.actionsTaken.instagramQuota = quota;
    if (quota && quota.used >= quota.total) {
      summary.message = `Instagram daily publishing quota reached (${quota.used}/${quota.total}). Queue is waiting.`;
      summary.durationMs = Date.now() - startTime;
      await updateSchedulerHeartbeat(adminClient, summary);
      return summary;
    }

    // Step E: Select Next Approved Eligible Submission
    const selection = await selectNextEligibleSubmission(1);
    summary.actionsTaken.submissionsConsidered = selection.totalEligible;

    if (selection.eligibleSubmissions.length === 0) {
      summary.message = `Publication slot ${currentSlotTime} WIB reached, but queue has no eligible approved submissions. Slot skipped.`;
      summary.durationMs = Date.now() - startTime;
      await updateSchedulerHeartbeat(adminClient, summary);
      return summary;
    }

    const targetSub = selection.eligibleSubmissions[0];

    // Step F: Create Publication Batch
    const { data: newBatch, error: batchErr } = await adminClient
      .from("publication_batches")
      .insert({
        submission_id: targetSub.id,
        scheduled_time: new Date().toISOString(),
        status: "scheduled",
        approved_for_publishing: true,
      })
      .select()
      .single();

    if (batchErr || !newBatch) {
      throw new Error(`Failed to create publication batch: ${batchErr?.message || "Unknown error"}`);
    }

    summary.actionsTaken.batchCreated = true;
    summary.actionsTaken.batchId = newBatch.id;

    // Link publication_item
    await adminClient.from("publication_items").insert({
      batch_id: newBatch.id,
      submission_id: targetSub.id,
      slide_order: 1,
    });

    // Step G: Reserve Slot Atomically
    const slotReservation = await reservePublicationSlot({
      wibDate: slotEval.currentWibDate,
      slotTime: currentSlotTime,
      batchId: newBatch.id,
      submissionId: targetSub.id,
    });

    if (!slotReservation.success) {
      // Slot collision or daily limit reached -> cancel batch and hold
      await adminClient
        .from("publication_batches")
        .update({ status: "cancelled" })
        .eq("id", newBatch.id);

      summary.status = "error";
      summary.message = `Slot reservation denied: ${slotReservation.error}`;
      summary.durationMs = Date.now() - startTime;
      await updateSchedulerHeartbeat(adminClient, summary);
      return summary;
    }

    // Step H: Explicit Server-Side Publication Asset Generation
    // Generates, validates zero-overflow, and persists feed_asset_paths & story_asset_path
    const assetGenResult = await generateAndPersistPublicationAssets({
      submissionId: targetSub.id,
      batchId: newBatch.id,
    });

    if (!assetGenResult.success) {
      await adminClient
        .from("publication_batches")
        .update({
          status: "failed",
        })
        .eq("id", newBatch.id);

      // Dikembalikan ke admin supaya tidak menghalangi fess lain di jadwal berikutnya.
      if (assetGenResult.validationError) {
        await adminClient
          .from("submissions")
          .update({
            status: "needs_review",
            moderation_status: "render_failed",
            moderation_reason: "Gambarnya tidak bisa dibuat, jadi fess ini belum tayang. Cek panjang tulisan, jenis huruf, atau fotonya.",
            updated_at: new Date().toISOString(),
          })
          .eq("id", targetSub.id)
          .in("status", ["approved", "queued"]);
      }

      summary.status = "error";
      summary.message = `Asset generation held: ${assetGenResult.validationError || assetGenResult.error}`;
      summary.durationMs = Date.now() - startTime;
      await updateSchedulerHeartbeat(adminClient, summary);
      return summary;
    }

    // Step I: Multi-Platform Publishing (Instagram Feed + Story, Threads Root + Reply)
    const pubResult = await executeMultiPlatformPublishing({
      batchId: newBatch.id,
      dryRun: options.dryRun,
    });

    summary.actionsTaken.publishingResult = pubResult;
    summary.message = `Publication batch ${newBatch.id} executed for slot ${currentSlotTime} WIB (${pubResult.overallStatus}).`;
  } catch (err) {
    summary.status = "error";
    summary.message = `Worker execution error: ${(err as Error).message}`;
  } finally {
    summary.durationMs = Date.now() - startTime;
    await updateSchedulerHeartbeat(adminClient, summary);
    await DistributedLockManager.releaseLock("lock:main_worker", workerId, lock.fencingToken);
  }

  return summary;
}

/**
 * Persists compact worker heartbeat and execution metrics in `scheduler_health`.
 */
async function updateSchedulerHeartbeat(
  adminClient: ReturnType<typeof createAdminSupabaseClient>,
  summary: WorkerExecutionSummary
): Promise<void> {
  try {
    const isSuccess = summary.status === "success" || summary.status === "skipped_disabled";
    await adminClient
      .from("scheduler_health")
      .upsert({
        id: "global",
        last_worker_run_at: summary.executionTime,
        ...(isSuccess ? { last_successful_run_at: summary.executionTime } : {}),
        last_worker_duration_ms: summary.durationMs,
        last_worker_status: summary.status,
        last_worker_report: summary as unknown as Json,
        updated_at: new Date().toISOString(),
      });
  } catch {
    // Graceful fallback if table not yet created
  }
}

/**
 * Processes durable `gemini_moderation` jobs from `queue_jobs` independently of publication automation.
 * Respects Gemini daily budget, moderation modes (manual, ai_assisted, smart_auto), and never auto-approves unmoderated content.
 */
async function processDurableModerationQueue(
  adminClient: ReturnType<typeof createAdminSupabaseClient>,
  workerId: string,
  maxJobs: number = 5
): Promise<number> {
  let processed = 0;
  try {
    const nowIso = new Date().toISOString();
    const { data: pendingJobs } = await adminClient
      .from("queue_jobs")
      .select("id, submission_id, attempt_count, max_attempts, claim_version")
      .eq("job_type", "gemini_moderation")
      .in("status", ["pending", "retry_pending"])
      .lte("next_attempt_at", nowIso)
      .order("priority", { ascending: true })
      .order("scheduled_at", { ascending: true })
      .limit(maxJobs);

    if (pendingJobs && pendingJobs.length > 0) {
      const leaseExpiry = new Date(Date.now() + 120 * 1000).toISOString();
      for (const job of pendingJobs) {
        if (!job.submission_id) continue;

        // Optimistic claim with fencing version check
        const { data: claimed } = await adminClient
          .from("queue_jobs")
          .update({
            status: "claimed",
            lease_owner: workerId,
            lease_expires_at: leaseExpiry,
            claim_version: job.claim_version + 1,
            attempt_count: job.attempt_count + 1,
            heartbeat_at: nowIso,
            updated_at: nowIso,
          })
          .eq("id", job.id)
          .eq("claim_version", job.claim_version)
          .select("id")
          .maybeSingle();

        if (!claimed) continue;

        try {
          const modRes = await processSubmissionModeration(job.submission_id);
          const doneAt = new Date().toISOString();
          if (modRes.success) {
            await adminClient
              .from("queue_jobs")
              .update({
                status: "completed",
                completed_at: doneAt,
                updated_at: doneAt,
              })
              .eq("id", job.id);
            processed++;
          } else {
            const nextAttempt = job.attempt_count + 1;
            const max = job.max_attempts || 4;
            const backoffMs = Math.min(60, Math.pow(2, nextAttempt) * 5) * 60 * 1000;
            await adminClient
              .from("queue_jobs")
              .update({
                status: nextAttempt >= max ? "failed" : "retry_pending",
                next_attempt_at: new Date(Date.now() + backoffMs).toISOString(),
                sanitized_error_message: modRes.error || "Moderation deferred",
                updated_at: doneAt,
              })
              .eq("id", job.id);
          }
        } catch (err) {
          const nextAttempt = job.attempt_count + 1;
          const max = job.max_attempts || 4;
          await adminClient
            .from("queue_jobs")
            .update({
              status: nextAttempt >= max ? "failed" : "retry_pending",
              next_attempt_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
              sanitized_error_message: (err as Error).message.slice(0, 200),
              updated_at: new Date().toISOString(),
            })
            .eq("id", job.id);
        }
      }
    }

    // Fallback sweep for any pending unreviewed submissions without a queue job
    if (processed === 0) {
      const batchRes = await runAutomatedModerationBatch(3);
      processed += batchRes.processed;
    }
  } catch (err) {
    console.warn("[BackgroundWorker] Durable moderation queue notice:", err);
  }
  return processed;
}
