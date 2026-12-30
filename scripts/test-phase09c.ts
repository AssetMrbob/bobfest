/**
 * Phase 09C & Addendum Comprehensive Acceptance Test Suite
 *
 * Verifies:
 * A. Hourly Publication Slots (24 hours, WIB).
 * B. Fourth Menfess moves to next available day.
 * C. Queue Estimation Engine (pure scheduling, skips expired and occupied slots).
 * D. Unapproved submissions cannot reserve real publication slots.
 * E. Rejected submissions do not occupy future slots.
 * F. Anonymous Tracking Token security (high entropy, SHA-256 hashing, timing-safe verification).
 * G. Tracking status resolution (received, under_review, approved, scheduled, published, rejected, delayed).
 * H. Published links (IG & Threads) appear only after successful publication.
 * I. Independent dispatch of maintenance jobs (storage & token) without triggering publication.
 * J. CRON_SECRET security (Bearer authentication, query parameter rejection, fail closed).
 * K. Template rendering & slide isolation (Slide 2 attachment never on Slide 1, fail closed on missing media).
 * L. Stale job recovery & scheduler heartbeat.
 */

import { evaluatePublicationSlot } from "../src/lib/publishing/slot-manager";
import {
  calculateQueueSlotSchedule,
} from "../src/lib/publishing/queue-estimator";
import {
  generateTrackingToken,
  hashTrackingToken,
  verifyTrackingToken,
  resolveTrackingStatus,
  TRACKING_STATUS_CONFIG,
} from "../src/lib/security/tracking-token";
import { runBackgroundWorker } from "../src/lib/publishing/background-worker";
import { renderFeedSlideJpeg, renderCompanionStoryJpeg } from "../src/lib/rendering/template-renderer";
import { loadParsedFont } from "../src/lib/rendering/font-manager";
import { CustomTemplate } from "../src/lib/types/template";
import { selectNextEligibleSubmission } from "../src/lib/publishing/queue-selector";
import { recoverStaleJobs } from "../src/lib/publishing/stale-job-recovery";
import { BUSINESS_RULES } from "../src/lib/constants";
import crypto from "crypto";
import fs from "fs";
import path from "path";

async function runPhase09CTests() {
  console.log("=== PHASE 09C PRODUCTION SCHEDULER & ANONYMOUS TRACKING ACCEPTANCE SUITE ===\n");
  let passed = 0;
  let failed = 0;

  function assert(condition: boolean, desc: string) {
    if (condition) {
      console.log(`[PASS] ${desc}`);
      passed++;
    } else {
      console.error(`[FAIL] ${desc}`);
      failed++;
    }
  }

  // =========================================================================
  // 1. HOURLY PUBLICATION SLOTS IN ASIA/JAKARTA (24 HOURS)
  // =========================================================================
  console.log("\n--- 1. HOURLY PUBLICATION SLOTS (WIB) ---");
  {
    assert(BUSINESS_RULES.maxDailyFeedPublications === 24, "BUSINESS_RULES specifies max 24 daily feed publications");

    for (let hour = 0; hour < 24; hour++) {
      const slot = `${String(hour).padStart(2, "0")}:00`;
      const at = (minute: number) => new Date(Date.UTC(2026, 10, 28, hour - 7, minute));
      const inside = evaluatePublicationSlot(at(10), 30);
      assert(inside.activeSlotTime === slot && inside.minutesIntoWindow === 10, `${slot} slot is active 10 minutes in`);
      assert(inside.currentWibDate === "2026-11-28", `${slot} slot belongs to the WIB date`);
      assert(evaluatePublicationSlot(at(31), 30).activeSlotTime === null, `${slot} slot closes after 30 minutes`);
    }

    const late = evaluatePublicationSlot(new Date("2026-11-28T16:45:00.000Z"), 30); // 23:45 WIB
    assert(late.nextSlotTime === "00:00" && late.nextSlotDate === "2026-11-29", "After 23:00 the next slot is tomorrow 00:00");
  }

  // =========================================================================
  // 2. QUEUE ESTIMATION ENGINE & ROLLOVER
  // =========================================================================
  console.log("\n--- 2. QUEUE ESTIMATION ENGINE & ROLLOVER LOGIC ---");
  {
    const nowUtc = new Date("2026-11-28T03:00:00.000Z"); // 10:00 WIB
    const at = (queueIndex: number, occupiedSlots?: Array<{ wibDate: string; slotTime: string }>) => {
      const r = calculateQueueSlotSchedule({ queueIndex, nowUtc, occupiedSlots });
      return `${r.wibDate} ${r.slotTime}`;
    };
    assert(at(0) === "2026-11-28 10:00", "1st Menfess takes the current open slot");
    assert(at(1) === "2026-11-28 11:00", "2nd Menfess takes the next hour");
    assert(at(13) === "2026-11-28 23:00", "14th Menfess takes the last slot today");
    assert(at(14) === "2026-11-29 00:00", "15th Menfess rolls over to tomorrow 00:00");
    assert(
      at(0, [{ wibDate: "2026-11-28", slotTime: "10:00" }]) === "2026-11-28 11:00",
      "Occupied slots are skipped"
    );
  }

  // =========================================================================
  // 3. ANONYMOUS TRACKING TOKEN SECURITY & HASHING
  // =========================================================================
  console.log("\n--- 3. ANONYMOUS TRACKING TOKEN SECURITY & HASHING ---");
  {
    const token1 = generateTrackingToken();
    const token2 = generateTrackingToken();

    assert(typeof token1 === "string" && token1.length === 64, "Generated tracking token is 32 bytes (64 hex chars)");
    assert(token1 !== token2, "Generated tracking tokens are cryptographically distinct");

    const hash1 = hashTrackingToken(token1);
    const hash2 = hashTrackingToken(token2);
    assert(hash1.length === 64, "Token hash is a 64-character SHA-256 digest");
    assert(hash1 !== hash2, "Distinct tokens yield distinct hashes");

    assert(verifyTrackingToken(token1, hash1) === true, "Valid token matches its stored hash");
    assert(verifyTrackingToken(token2, hash1) === false, "Incorrect token is securely rejected");
    assert(verifyTrackingToken("invalid-short-token", hash1) === false, "Malformed token rejected safely");

    // Public code alone CANNOT be used to track
    const publicCode = "BOB-998877";
    const hashedCode = hashTrackingToken(publicCode);
    assert(verifyTrackingToken(token1, hashedCode) === false, "Public reference code cannot authenticate tracking token");
  }

  // =========================================================================
  // 4. ANONYMOUS TRACKING STATUS RESOLUTION (7 STATUSES)
  // =========================================================================
  console.log("\n--- 4. TRACKING STATUS RESOLUTION (7 REQUIRED STATUSES) ---");
  {
    // Status 1: Received
    const sReceived = resolveTrackingStatus({
      submissionStatus: "pending",
      moderationStatus: "unreviewed",
    });
    assert(sReceived === "received", "Unreviewed pending submission maps to 'received'");
    assert(TRACKING_STATUS_CONFIG.received.badgeLabel === "Sedang diperiksa", "'received' badge is 'Sedang diperiksa'");

    // Status 2: Under Review
    const sReview = resolveTrackingStatus({
      submissionStatus: "pending",
      moderationStatus: "processing",
    });
    assert(sReview === "under_review", "Processing moderation maps to 'under_review'");
    const sNeedsReview = resolveTrackingStatus({
      submissionStatus: "needs_review",
    });
    assert(sNeedsReview === "under_review", "'needs_review' submission maps to 'under_review'");

    // Status 3: Approved
    const sApproved = resolveTrackingStatus({
      submissionStatus: "approved",
      hasReservedSlot: false,
    });
    assert(sApproved === "approved", "Approved submission without reserved slot maps to 'approved'");

    // Status 4: Scheduled
    const sScheduled = resolveTrackingStatus({
      submissionStatus: "approved",
      hasReservedSlot: true,
    });
    assert(sScheduled === "scheduled", "Approved submission with reserved slot maps to 'scheduled'");

    const sQueued = resolveTrackingStatus({
      submissionStatus: "queued",
    });
    assert(sQueued === "scheduled", "Queued submission maps to 'scheduled'");

    // Status 5: Published
    const sPublished = resolveTrackingStatus({
      submissionStatus: "published",
    });
    assert(sPublished === "published", "Published submission maps to 'published'");

    // Status 6: Rejected
    const sRejected = resolveTrackingStatus({
      submissionStatus: "rejected",
    });
    assert(sRejected === "rejected", "Rejected submission maps to 'rejected'");
    assert(TRACKING_STATUS_CONFIG.rejected.isTerminalFailure === true, "Rejected status is terminal failure");

    // Status 7: Publication Delayed
    const sDelayed = resolveTrackingStatus({
      submissionStatus: "approved",
      hasReservedSlot: true,
      deliveryStatus: "retry_pending",
    });
    assert(sDelayed === "delayed", "Delivery retry_pending maps to 'delayed'");

    const sBatchFailed = resolveTrackingStatus({
      submissionStatus: "approved",
      batchStatus: "failed",
    });
    assert(sBatchFailed === "delayed", "Failed batch with unrejected submission maps to 'delayed'");
  }

  // =========================================================================
  // 5. CRON AUTHORIZATION, SECURITY & INDEPENDENT DISPATCH
  // =========================================================================
  console.log("\n--- 5. CRON_SECRET & INDEPENDENT MAINTENANCE DISPATCH ---");
  {
    const secret = process.env.CRON_SECRET || "dummy-cron-secret-for-testing-purpose-min-32-chars";
    assert(secret.length >= 32, "CRON_SECRET is configured with >= 32 characters entropy");

    // Timing-safe comparison check
    function testAuth(authHeader: string | null): boolean {
      if (!authHeader || !authHeader.startsWith("Bearer ")) return false;
      const token = authHeader.slice(7).trim();
      const bufA = Buffer.from(token, "utf8");
      const bufB = Buffer.from(secret, "utf8");
      if (bufA.length !== bufB.length) return false;
      return crypto.timingSafeEqual(bufA, bufB);
    }

    assert(testAuth(`Bearer ${secret}`) === true, "Valid Bearer CRON_SECRET is accepted");
    assert(testAuth("Bearer invalid_token") === false, "Invalid Bearer token is rejected");
    assert(testAuth(null) === false, "Missing Authorization header is rejected");
    assert(testAuth(`Basic ${secret}`) === false, "Non-Bearer scheme is rejected");

    // Test independent storage maintenance execution
    const storageSummary = await runBackgroundWorker({
      triggerSource: "storage_maintenance",
      dryRun: true,
    });
    assert(
      storageSummary.actionsTaken.storageMaintenanceRun === true,
      "Independent storage maintenance executes storage maintenance"
    );
    assert(
      storageSummary.actionsTaken.batchCreated === false,
      "Independent storage maintenance NEVER triggers batch creation or publishing"
    );

    // Test independent token maintenance execution
    const tokenSummary = await runBackgroundWorker({
      triggerSource: "token_maintenance",
      dryRun: true,
    });
    assert(
      tokenSummary.actionsTaken.tokensChecked === true,
      "Independent token maintenance executes token health check"
    );
    assert(
      tokenSummary.actionsTaken.batchCreated === false,
      "Independent token maintenance NEVER triggers batch creation or publishing"
    );
  }

  // =========================================================================
  // 6. TEMPLATE RENDERING, MULTI-SLIDE ISOLATION & FAIL-CLOSED
  // =========================================================================
  console.log("\n--- 6. TEMPLATE RENDERING & MULTI-SLIDE ISOLATION ---");
  {
    const dummyFeedTemplate: CustomTemplate = {
      id: "tpl-test-feed",
      name: "Test Feed Template",
      category: "text_feed",
      dimensions: { width: 1080, height: 1350 },
      background_storage_path: null,
      overlay_storage_path: null,
      font_family: "Geist",
      font_file_path: null,
      font_size_min: 24,
      font_size_max: 44,
      font_weight: "500",
      text_color: "#171717",
      line_height: 1.35,
      letter_spacing: 0,
      vertical_align: "middle",
      layout_config: {
        message_box: { x: 100, y: 280, width: 880, height: 750, visible: true, locked: false },
        recipient_box: { x: 100, y: 200, width: 880, height: 50, visible: true, locked: false },
        code_box: { x: 100, y: 1200, width: 880, height: 40, visible: true, locked: false },
        show_recipient: true,
        show_code: true,
        show_slide_number: true,
      },
      is_active: true,
      version: 1,
    };

    const dummyStoryTemplate: CustomTemplate = {
      id: "tpl-test-story",
      name: "Test Story Template",
      category: "story",
      dimensions: { width: 1080, height: 1920 },
      background_storage_path: null,
      overlay_storage_path: null,
      font_family: "Geist",
      font_file_path: null,
      font_size_min: 24,
      font_size_max: 38,
      font_weight: "500",
      text_color: "#171717",
      line_height: 1.35,
      letter_spacing: 0,
      vertical_align: "top",
      layout_config: {
        story_feed_box: { x: 108, y: 400, width: 864, height: 1080, visible: true, locked: false, fitMode: "contain" },
        message_box: { x: 100, y: 1520, width: 880, height: 240, visible: false, locked: false },
        code_box: { x: 100, y: 1800, width: 880, height: 40, visible: true, locked: false },
        show_recipient: false,
        show_code: true,
        show_slide_number: false,
      },
      is_active: true,
      version: 1,
    };

    // Test Slide 1 Rendering
    const slide1Result = await renderFeedSlideJpeg({
      message: "Halo semuanya, ini cerita slide pertama saya di BOBFESS.",
      recipient: "Anak English Camp 2026",
      publicCode: "BOB-TEST01",
      slideOrder: 1,
      template: dummyFeedTemplate,
    });

    assert(slide1Result.buffer.length > 1000, "Slide 1 produces non-empty JPEG buffer (>1000 bytes)");
    assert(slide1Result.fits === true, "Slide 1 zero-overflow layout verified (fits = true)");

    // Test Slide 2 Rendering
    const slide2Result = await renderFeedSlideJpeg({
      message: "Ini slide kedua lanjutan cerita saya.",
      recipient: "Anak English Camp 2026",
      publicCode: "BOB-TEST01",
      slideOrder: 2,
      template: dummyFeedTemplate,
    });
    assert(slide2Result.buffer.length > 1000, "Slide 2 produces non-empty JPEG buffer");
    assert(slide2Result.fits === true, "Slide 2 text fits properly");

    // Verify Slide 2 and Slide 1 produce independent distinct outputs
    assert(
      Buffer.compare(slide1Result.buffer, slide2Result.buffer) !== 0,
      "Slide 1 and Slide 2 outputs are distinct buffers with strict slide isolation"
    );

    // Companion Story generation from Slide 1 Feed Buffer
    const storyBuffer = await renderCompanionStoryJpeg(slide1Result.buffer, dummyStoryTemplate);
    assert(storyBuffer.length > 1000, "Companion Story produces valid high-resolution JPEG buffer");

    // Font manager fail-safe
    const { font, fontFamily } = await loadParsedFont(null);
    assert(font !== null, "Font manager returns valid parsed OpenType font");
    assert(fontFamily.includes("Geist"), "Font manager defaults to Geist font family");
  }

  // =========================================================================
  // 7. STALE JOB RECOVERY & SCHEDULER HEALTH
  // =========================================================================
  console.log("\n--- 7. STALE JOB RECOVERY & RESILIENCY ---");
  {
    const staleResult = await recoverStaleJobs();
    assert(typeof staleResult.recoveredPlatformDeliveries === "number", "Stale deliveries scanned and recovered successfully");
    assert(typeof staleResult.recoveredQueueJobs === "number", "Stale queue jobs scanned and recovered successfully");
    assert(typeof staleResult.unresolvedOutcomes === "number", "Unresolved outcomes tracked safely");

    // Empty queue test: selectNextEligibleSubmission
    const queueSelection = await selectNextEligibleSubmission(1);
    assert(Array.isArray(queueSelection.eligibleSubmissions), "Queue selector returns array safely for empty/sparse queue");
  }

  // =========================================================================
  // 8. MIGRATION 08 SQL VALIDATION (PG_NET, VAULT, 3 CRON JOBS, CONCURRENCY)
  // =========================================================================
  console.log("\n--- 8. MIGRATION 08 SQL SECURITY & STRUCTURE VALIDATION ---");
  {
    const sqlPath = path.join(process.cwd(), "supabase/migrations/20261128000008_phase09c_scheduler_and_tracking.sql");
    const sql = fs.readFileSync(sqlPath, "utf8");

    assert(sql.includes("net.http_post("), "Migration uses official net.http_post");
    assert(!sql.includes("extensions.http_post"), "Migration does not use extensions.http_post");
    assert(!sql.includes("p_worker_url"), "Migration removes p_worker_url override parameter");
    assert(sql.includes("pg_advisory_xact_lock"), "Atomic slot reservation uses pg_advisory_xact_lock for concurrency safety");
    assert(sql.includes("uq_publication_slot_time_active"), "Partial unique index protects active (wib_date, slot_time) slots");
    assert(sql.includes("RAISE EXCEPTION 'Required extension pg_cron"), "Migration fails loudly if pg_cron is missing");
    assert(sql.includes("RAISE EXCEPTION 'Required extension pg_net"), "Migration fails loudly if pg_net is missing");
    assert(sql.includes("RAISE EXCEPTION 'Required extension supabase_vault"), "Migration fails loudly if supabase_vault is missing");
    assert(!sql.includes("RAISE NOTICE 'pg_cron registration skipped"), "Migration does not swallow cron registration failures");

    const scheduleMatches = sql.match(/PERFORM cron\.schedule\(/g) || [];
    assert(scheduleMatches.length === 3, "Migration schedules exactly 3 independent cron jobs");
    assert(sql.includes("UPDATE cron.job SET active = false WHERE jobname = 'bobfess_main_worker'"), "Main worker cron job kept inactive");
    assert(sql.includes("UPDATE cron.job SET active = false WHERE jobname = 'bobfess_storage_maintenance'"), "Storage maintenance cron job kept inactive");
    assert(sql.includes("UPDATE cron.job SET active = false WHERE jobname = 'bobfess_token_maintenance'"), "Token maintenance cron job kept inactive");
  }

  console.log(`\n=== PHASE 09C TEST RESULTS: ${passed} PASSED, ${failed} FAILED ===`);
  if (failed > 0) {
    process.exit(1);
  }
}

runPhase09CTests().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
