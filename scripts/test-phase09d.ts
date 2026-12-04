import fs from "fs";
import path from "path";
import { createAdminSupabaseClient } from "../src/lib/supabase/admin";
import { estimatePublicationSchedule } from "../src/lib/publishing/queue-estimator";
import { runBackgroundWorker } from "../src/lib/publishing/background-worker";
import { TRACKING_STATUS_CONFIG } from "../src/lib/security/tracking-token";

async function runPhase09DTests() {
  console.log("=== PHASE 09D PERFORMANCE, SCHEDULER DRY-RUN FIX & SIMPLIFIED UX SUITE ===\n");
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

  // 1. Measured Latency Profiling
  console.log("\n--- 1. PERFORMANCE & LATENCY MEASUREMENT ---");
  {
    const supabase = createAdminSupabaseClient();

    const t0 = Date.now();
    await Promise.all([
      supabase.from("app_settings").select("accept_submissions, max_message_length").eq("id", "global").maybeSingle(),
      estimatePublicationSchedule(),
    ]);
    const tConcurrent = Date.now() - t0;

    const tEstStart = Date.now();
    const est = await estimatePublicationSchedule();
    const tEst = Date.now() - tEstStart;

    console.log(`  [METRIC] Concurrent pre-check + estimator: ${tConcurrent} ms`);
    console.log(`  [METRIC] Optimized estimatePublicationSchedule(): ${tEst} ms`);

    assert(typeof est.formattedScheduleWIB === "string" && est.formattedScheduleWIB.includes("WIB"), "Optimized queue estimator returns valid WIB schedule");
    assert(tEst < 3000, `Optimized queue estimator completes well under 3000ms (${tEst}ms)`);
  }

  // 2. Submission Critical Path & Durable Moderation Queue
  console.log("\n--- 2. SUBMISSION CRITICAL PATH & DURABLE MODERATION QUEUE ---");
  {
    const routeSrc = fs.readFileSync(path.join(process.cwd(), "src/app/api/submissions/route.ts"), "utf8");
    assert(!routeSrc.includes("processSubmissionModeration("), "Submission route does NOT call synchronous Gemini moderation");
    assert(routeSrc.includes('job_type: "gemini_moderation"'), "Submission route enqueues durable gemini_moderation job in queue_jobs");
    assert(routeSrc.includes("Promise.all(["), "Submission route runs independent queries concurrently");
    assert(routeSrc.includes("slide_id: slideIdByOrder.get(s.slideOrder)"), "Media assets are strictly linked to their specific slide_id");
    assert(
      !/NextResponse\.json\([\s\S]{0,200}(dbError\.message|err\.message|finalizeErr\.message)/.test(routeSrc),
      "Submission route never leaks raw DB errors in JSON responses"
    );
  }

  // 3. Final Scheduler Dry-Run Fix & Master Gate Enforcement
  console.log("\n--- 3. SCHEDULER DRY-RUN FIX & MASTER GATE ---");
  {
    const workerRouteSrc = fs.readFileSync(path.join(process.cwd(), "src/app/api/cron/worker/route.ts"), "utf8");
    const workerSrc = fs.readFileSync(path.join(process.cwd(), "src/lib/publishing/background-worker.ts"), "utf8");
    const mig09Src = fs.readFileSync(
      path.join(process.cwd(), "supabase/migrations/20261204000009_phase09d_scheduler_and_estimation.sql"),
      "utf8"
    );

    assert(workerRouteSrc.includes("const dryRun = body.dryRun === false ? false : true;"), "Worker route defaults to dryRun: true unless explicitly false");
    assert(workerRouteSrc.includes('const forceRunSlot = triggerSource === "manual" ? Boolean(body.forceRunSlot) : false;'), "Cron requests cannot pass forceRunSlot");
    assert(workerSrc.includes("if (!isAutomationEnabled) {"), "Master automation gate cannot be bypassed by forceRunSlot");
    assert(workerSrc.includes("if (options.dryRun) {"), "Dry-run mode exits safely before creating batches or reserving slots");
    assert(workerSrc.includes("processDurableModerationQueue("), "Worker processes durable moderation queue independently of master_automation_enabled");
    assert(workerSrc.includes("dueReservedBatches"), "Worker processes manually reserved due batches");
    assert(mig09Src.includes("'dryRun', false"), "invoke_bobfess_worker explicitly sends dryRun: false");
    assert(mig09Src.includes("cron.alter_job(v_job_id, active => false)"), "Migration 09 reconciles cron.alter_job keeping all jobs inactive");

    // Live safe dry-run test against worker (master_automation_enabled is OFF)
    const drySummary = await runBackgroundWorker({
      triggerSource: "cron",
      forceRunSlot: true, // Should NOT bypass master_automation_enabled
      dryRun: true,
    });
    assert(drySummary.status === "skipped_disabled", "Live worker with forceRunSlot=true still respects master_automation_enabled=false");
    assert(drySummary.actionsTaken.batchCreated === false, "Dry-run/disabled worker never creates a batch");
  }

  // 4. Simplified Public UI/UX & Copywriting (Addendum)
  console.log("\n--- 4. SIMPLIFIED PUBLIC UI/UX & COPYWRITING ---");
  {
    const formSrc = fs.readFileSync(path.join(process.cwd(), "src/components/public/submission-form.tsx"), "utf8");
    const mediaSrc = fs.readFileSync(path.join(process.cwd(), "src/components/public/media-attachment.tsx"), "utf8");
    const trackSrc = fs.readFileSync(path.join(process.cwd(), "src/app/track/[token]/tracking-client.tsx"), "utf8");

    assert(formSrc.includes("Fess berhasil dikirim!"), "Success screen has 'Fess berhasil dikirim!'");
    assert(formSrc.includes("Tunggu cerita kamu tayang, ya!"), "Success screen has 'Tunggu cerita kamu tayang, ya!'");
    assert(formSrc.includes("Estimasi tayang jika disetujui"), "Success screen has 'Estimasi tayang jika disetujui'");
    assert(formSrc.includes("Lacak Fess Saya"), "Success screen has 'Lacak Fess Saya'");
    assert(formSrc.includes("Salin link pelacakan"), "Success screen has 'Salin link pelacakan'");
    assert(formSrc.includes("Simpan link untuk mengecek status Fess kamu."), "Success screen has reminder");
    assert(formSrc.includes("Kirim Fess Lainnya"), "Success screen has 'Kirim Fess Lainnya'");
    assert(!formSrc.includes("Kode Referensi"), "Success screen hides reference code label");

    assert(formSrc.includes("Tambah slide"), "Form uses 'Tambah slide'");
    assert(formSrc.includes("Kirim Fess"), "Form uses 'Kirim Fess'");
    assert(formSrc.includes("Sedang mengirim..."), "Form uses 'Sedang mengirim...'");
    assert(mediaSrc.includes("Tambah foto"), "Media attachment uses 'Tambah foto'");

    assert(TRACKING_STATUS_CONFIG.received.badgeLabel === "Sedang diperiksa", "Tracking status label: Sedang diperiksa");
    assert(TRACKING_STATUS_CONFIG.approved.badgeLabel === "Disetujui", "Tracking status label: Disetujui");
    assert(TRACKING_STATUS_CONFIG.scheduled.badgeLabel === "Dijadwalkan tayang", "Tracking status label: Dijadwalkan tayang");
    assert(TRACKING_STATUS_CONFIG.published.badgeLabel === "Sudah tayang", "Tracking status label: Sudah tayang");
    assert(TRACKING_STATUS_CONFIG.rejected.badgeLabel === "Belum bisa ditayangkan", "Tracking status label: Belum bisa ditayangkan");
    assert(TRACKING_STATUS_CONFIG.delayed.badgeLabel === "Jadwal tayang berubah", "Tracking status label: Jadwal tayang berubah");
    assert(!trackSrc.includes("steps.map"), "Tracking page removed multi-step timeline");
  }

  console.log(`\n=== PHASE 09D TEST RESULTS: ${passed} PASSED, ${failed} FAILED ===`);
  if (failed > 0) {
    process.exit(1);
  }
}

runPhase09DTests().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
