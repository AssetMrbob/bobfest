import assert from "node:assert/strict";
import fs from "node:fs";
import sharp from "sharp";
import { createAdminSupabaseClient } from "../src/lib/supabase/admin";
import { evaluatePublicationSlot } from "../src/lib/publishing/slot-manager";
import { runBackgroundWorker } from "../src/lib/publishing/background-worker";
import { renderFeedSlideJpeg, renderCompanionStoryJpeg } from "../src/lib/rendering/template-renderer";
import { CustomTemplate } from "../src/lib/types/template";

async function main() {
  console.log("=== PHASE 10B FINAL SCHEDULER & AUTOMATION TEST SUITE ===\n");
  const supabase = createAdminSupabaseClient();

  // 1. Verify current safe production state
  const { data: settings } = await supabase
    .from("app_settings")
    .select("master_automation_enabled, moderation_mode, catchup_window_minutes")
    .eq("id", "global")
    .single();

  assert.equal(settings?.master_automation_enabled, false, "master_automation_enabled must be OFF");
  console.log(`[PASS] Production state: master_automation_enabled=false, moderation_mode=${settings?.moderation_mode}`);

  // 2. Verify live production endpoint connectivity & auth (https://www.kampunginggrisfess.my.id/api/cron/worker)
  const prodWorkerUrl = "https://www.kampunginggrisfess.my.id/api/cron/worker";
  const cronSecret = process.env.CRON_SECRET;
  assert.ok(cronSecret && cronSecret.length >= 16, "CRON_SECRET missing in env");

  const unauthRes = await fetch(prodWorkerUrl, { method: "GET" });
  assert.equal(unauthRes.status, 401, `Expected 401 for unauthorized GET, got ${unauthRes.status}`);

  const querySecretRes = await fetch(`${prodWorkerUrl}?secret=${encodeURIComponent(cronSecret)}`, {
    method: "GET",
  });
  assert.equal(querySecretRes.status, 401, `Expected 401 for query-string secret, got ${querySecretRes.status}`);

  const authDiagRes = await fetch(prodWorkerUrl, {
    method: "GET",
    headers: { Authorization: `Bearer ${cronSecret}` },
  });
  assert.equal(authDiagRes.status, 200, `Expected 200 for authorized diagnostic GET, got ${authDiagRes.status}`);
  const authDiagJson = await authDiagRes.json();
  assert.equal(authDiagJson.diagnostic, true);
  assert.equal(authDiagJson.summary?.automationEnabled, false);
  console.log("[PASS] Live production worker endpoint connectivity & auth verified (401 unauth/query, 200 diagnostic)");

  // 3. Dry-run safety verification (strictly non-mutating)
  const { data: healthBefore } = await supabase
    .from("scheduler_health")
    .select("updated_at")
    .eq("id", "global")
    .maybeSingle();

  const dryCron = await runBackgroundWorker({ triggerSource: "cron", dryRun: true });
  assert.equal(dryCron.status, "skipped_disabled");
  assert.equal(dryCron.actionsTaken.staleJobsRecovered, 0);
  assert.equal(dryCron.actionsTaken.moderationJobsProcessed, 0);
  assert.equal(dryCron.actionsTaken.batchCreated, false);

  const dryStorage = await runBackgroundWorker({ triggerSource: "storage_maintenance", dryRun: true });
  assert.equal(dryStorage.actionsTaken.storageMaintenanceRun, false);

  const dryToken = await runBackgroundWorker({ triggerSource: "token_maintenance", dryRun: true });
  assert.equal(dryToken.actionsTaken.tokensChecked, false);

  const { data: healthAfter } = await supabase
    .from("scheduler_health")
    .select("updated_at")
    .eq("id", "global")
    .maybeSingle();

  assert.equal(
    healthAfter?.updated_at,
    healthBefore?.updated_at,
    "Dry-run must NOT mutate scheduler_health heartbeat"
  );

  const forceDisabled = await runBackgroundWorker({
    triggerSource: "manual",
    forceRunSlot: true,
    dryRun: false,
  });
  assert.equal(forceDisabled.status, "skipped_disabled");
  assert.equal(forceDisabled.actionsTaken.batchCreated, false);
  console.log("[PASS] Dry-run non-mutating & forceRunSlot cannot bypass master_automation_enabled=false");

  // 4. Publication Slot Evaluation (Asia/Jakarta)
  const slot12 = evaluatePublicationSlot(new Date("2026-12-07T05:00:00.000Z"), 30); // 12:00 WIB
  assert.equal(slot12.isPublicationWindow, true);
  assert.equal(slot12.activeSlotTime, "12:00");

  const slot12Catchup = evaluatePublicationSlot(new Date("2026-12-07T05:30:00.000Z"), 30); // 12:30 WIB
  assert.equal(slot12Catchup.isPublicationWindow, true);
  assert.equal(slot12Catchup.activeSlotTime, "12:00");

  const slot12Expired = evaluatePublicationSlot(new Date("2026-12-07T05:31:00.000Z"), 30); // 12:31 WIB
  assert.equal(slot12Expired.isPublicationWindow, false);

  const slot15 = evaluatePublicationSlot(new Date("2026-12-07T08:00:00.000Z"), 30); // 15:00 WIB
  assert.equal(slot15.isPublicationWindow, true);
  assert.equal(slot15.activeSlotTime, "15:00");

  const slot19 = evaluatePublicationSlot(new Date("2026-12-07T12:00:00.000Z"), 30); // 19:00 WIB
  assert.equal(slot19.isPublicationWindow, true);
  assert.equal(slot19.activeSlotTime, "19:00");

  const outside20 = evaluatePublicationSlot(new Date("2026-12-07T13:00:00.000Z"), 30); // 20:00 WIB
  assert.equal(outside20.isPublicationWindow, false);
  assert.equal(outside20.nextSlotDate, "2026-12-08");
  assert.equal(outside20.nextSlotTime, "12:00");

  const rollover = evaluatePublicationSlot(new Date("2026-12-07T17:05:00.000Z"), 30); // 00:05 WIB Dec 8
  assert.equal(rollover.currentWibDate, "2026-12-08");
  assert.equal(rollover.isPublicationWindow, false);
  console.log("[PASS] Asia/Jakarta 12:00, 15:00, 19:00, catch-up, outside-window, and date rollover verified");

  // 5. Atomic Slot Reservation & Daily Cap on isolated future date 2099-12-31
  const testDate = "2099-12-31";
  const createdSubIds: string[] = [];
  const createdBatchIds: string[] = [];

  try {
    for (const slotTime of ["12:00", "15:00", "19:00"] as const) {
      const { data: sub, error: subErr } = await supabase
        .from("submissions")
        .insert({
          public_code: `TEST10B-${slotTime.replace(":", "")}`,
          message: `TEST Phase 10B slot ${slotTime}`,
          status: "approved",
          moderation_status: "approved",
        })
        .select("id")
        .single();
      assert.ifError(subErr);
      createdSubIds.push(sub.id);

      const { data: batch, error: batchErr } = await supabase
        .from("publication_batches")
        .insert({
          scheduled_time: `${testDate}T05:00:00.000Z`,
          status: "scheduled",
          submission_id: sub.id,
        })
        .select("id")
        .single();
      assert.ifError(batchErr);
      createdBatchIds.push(batch.id);

      const { data: res, error: resErr } = await supabase.rpc("reserve_publication_slot_atomic", {
        p_wib_date: testDate,
        p_slot_time: slotTime,
        p_batch_id: batch.id,
        p_submission_id: sub.id,
      });
      assert.ifError(resErr);
      assert.equal(res?.success, true, `Slot ${slotTime} reservation failed: ${res?.error}`);
    }

    // Attempt duplicate slot 12:00 on same date -> MUST fail
    const { data: dupRes } = await supabase.rpc("reserve_publication_slot_atomic", {
      p_wib_date: testDate,
      p_slot_time: "12:00",
      p_batch_id: createdBatchIds[0],
      p_submission_id: createdSubIds[0],
    });
    assert.equal(dupRes?.success, false, "Duplicate slot reservation must be rejected");
    console.log("[PASS] Atomic 3-slot/day reservation & duplicate slot protection verified on isolated date 2099-12-31");
  } finally {
    await supabase.from("publication_slots").delete().eq("wib_date", testDate);
    if (createdBatchIds.length > 0) {
      await supabase.from("publication_batches").delete().in("id", createdBatchIds);
    }
    if (createdSubIds.length > 0) {
      await supabase.from("submissions").delete().in("id", createdSubIds);
    }
  }

  // 6. Gemini daily budget & moderation independence check
  const geminiSrc = fs.readFileSync("src/lib/gemini/moderation-worker.ts", "utf8");
  assert.ok(geminiSrc.includes("DEFAULT_DAILY_BUDGET = 50"), "Gemini daily budget of 50 must remain enforced");
  const { count: pendingModCount } = await supabase
    .from("queue_jobs")
    .select("id", { count: "exact", head: true })
    .eq("job_type", "gemini_moderation")
    .in("status", ["pending", "retry_pending"]);
  console.log(`[PASS] Gemini budget=50 verified; pending moderation jobs currently in queue: ${pendingModCount ?? 0}`);

  // 7. Rendering Readiness with existing saved active production templates (read-only)
  const { data: activeTemplates, error: tplErr } = await supabase
    .from("templates")
    .select("*")
    .eq("is_active", true);
  assert.ifError(tplErr);

  const textTpl = activeTemplates?.find((t) => t.category === "text_feed") as unknown as CustomTemplate;
  const photoTpl = activeTemplates?.find((t) => t.category === "photo_feed") as unknown as CustomTemplate;
  const storyTpl = activeTemplates?.find((t) => t.category === "story") as unknown as CustomTemplate;
  assert.ok(textTpl && photoTpl && storyTpl, "All 3 active templates must exist");

  const sampleTimestamp = "2026-12-07T05:00:00.000Z"; // 07 Des 2026 · 12:00 WIB
  const testPhoto = await sharp({
    create: { width: 900, height: 900, channels: 3, background: { r: 96, g: 165, b: 250 } },
  })
    .jpeg({ quality: 85 })
    .toBuffer();

  const textFeedRes = await renderFeedSlideJpeg({
    template: textTpl,
    message: "Uji coba rendering Text Feed Phase 10B.",
    publicCode: "TEST-10B",
    publicationTimestamp: sampleTimestamp,
  });
  const textMeta = await sharp(textFeedRes.buffer).metadata();
  assert.equal(textMeta.width, 1080);
  assert.equal(textMeta.height, 1350);

  const photoFeedRes = await renderFeedSlideJpeg({
    template: photoTpl,
    message: "Uji coba rendering Photo Feed Phase 10B.",
    publicCode: "TEST-10B",
    photoBuffer: testPhoto,
    slideOrder: 1,
    publicationTimestamp: sampleTimestamp,
  });
  const photoMeta = await sharp(photoFeedRes.buffer).metadata();
  assert.equal(photoMeta.width, 1080);
  assert.equal(photoMeta.height, 1350);

  const slide2Res = await renderFeedSlideJpeg({
    template: textTpl,
    message: "Slide kedua carousel Phase 10B.",
    publicCode: "TEST-10B",
    slideOrder: 2,
    publicationTimestamp: sampleTimestamp,
  });
  const slide2Meta = await sharp(slide2Res.buffer).metadata();
  assert.equal(slide2Meta.width, 1080);
  assert.equal(slide2Meta.height, 1350);

  const storyBuffer = await renderCompanionStoryJpeg(
    photoFeedRes.buffer,
    storyTpl,
    undefined,
    undefined,
    sampleTimestamp,
    {
      message: "Uji coba rendering Photo Feed Phase 10B.",
      publicCode: "TEST-10B",
    }
  );
  const storyMeta = await sharp(storyBuffer).metadata();
  assert.equal(storyMeta.width, 1080);
  assert.equal(storyMeta.height, 1920);
  console.log("[PASS] Rendering readiness verified: Text Feed (1080x1350), Photo Feed (1080x1350), 2-slide carousel, Companion Story (1080x1920)");

  console.log("\n✅ PHASE 10B FINAL SCHEDULER & AUTOMATION SUITE PASSED!");
}

main().catch((err) => {
  console.error("❌ Phase 10B test failed:", err);
  process.exit(1);
});
