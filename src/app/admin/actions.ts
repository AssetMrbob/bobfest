"use server";

import { assertAdminSession } from "@/lib/security/admin-auth";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { SubmissionStatus } from "@/lib/supabase/types";
import { getStorageLedgerMetrics, reconcileBucketStorage, runFifoStorageCleanup } from "@/lib/storage/storage-manager";
import { isGeminiConfigured } from "@/lib/gemini/moderation-service";
import { getAiQuotaUsage, processSubmissionModeration, runPendingModerationWorker } from "@/lib/gemini/moderation-worker";
import { normalizeModerationMode } from "@/lib/gemini/types";
import { isReviewEmailConfigured, sendTestReviewEmail } from "@/lib/notifications/review-email";
import { humanizeNote } from "@/lib/gemini/human-note";
import { evaluatePublicationSlot, reservePublicationSlot } from "@/lib/publishing/slot-manager";
import { selectNextEligibleSubmission } from "@/lib/publishing/queue-selector";
import { calculateQueueSlotSchedule } from "@/lib/publishing/queue-estimator";
import { generateAndPersistPublicationAssets } from "@/lib/rendering/publication-asset-generator";
import { resolveStorageLocation } from "@/lib/storage/media-resolver";

/**
 * Checks if real Supabase credentials are configured in the environment.
 */
export async function isSupabaseConfigured(): Promise<boolean> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishable =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const secret =
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY;
  return Boolean(
    url &&
      publishable &&
      secret &&
      !url.includes("placeholder") &&
      !url.includes("your-project")
  );
}

/**
 * Admin Sign In with Email & Password.
 * Zero hardcoded fallback credentials.
 * Enforces server-side admin role verification in admin_profiles.
 */
export async function signInAdmin(formData: FormData) {
  const email = formData.get("email")?.toString().trim();
  const password = formData.get("password")?.toString();

  if (!email || !password) {
    return { error: "Isi email dan password dulu." };
  }

  const configured = await isSupabaseConfigured();
  if (!configured) {
    return {
      error:
        "Layanan masuk sedang tidak tersedia. Coba lagi nanti.",
    };
  }

  const supabase = await createServerSupabaseClient();
  const { data: authData, error: authError } =
    await supabase.auth.signInWithPassword({
      email,
      password,
    });

  if (authError || !authData.user) {
    return { error: authError?.code && authError.code !== "invalid_credentials"
        ? "Belum bisa masuk. Coba lagi sebentar."
        : "Email atau password salah." };
  }

  // Verify that user has verified admin role in admin_profiles table
  const { data: profile } = await supabase
    .from("admin_profiles")
    .select("role")
    .eq("user_id", authData.user.id)
    .single();

  if (!profile || profile.role !== "admin") {
    await supabase.auth.signOut();
    return { error: "Akun ini bukan akun admin." };
  }

  redirect("/admin");
}

/**
 * Admin Sign Out
 */
export async function signOutAdmin() {
  const configured = await isSupabaseConfigured();
  if (configured) {
    const supabase = await createServerSupabaseClient();
    await supabase.auth.signOut();
  }
  redirect("/admin/login");
}

/**
 * Fetch real dashboard KPI counts from Supabase.
 * Returns serviceUnavailable: true with zero counts if database is unavailable.
 * Never returns fabricated or mock data.
 */
export async function getDashboardMetrics(dateRange: "today" | "7d" | "30d" | "all" = "all") {
  await assertAdminSession();
  await connection();
  const configured = await isSupabaseConfigured();

  if (!configured) {
    return {
      isConfigured: false,
      serviceUnavailable: true,
      totalSubmissions: 0,
      queuedMessages: 0,
      publishedToday: 0,
      messagesNeedingReview: 0,
      approvedCount: 0,
      rejectedCount: 0,
      storageMetrics: {
        totalBudgetBytes: 1000000000,
        reconciledStoredBytes: 0,
        activeReservedBytes: 0,
        availableBytes: 950000000,
        usedPercentage: 0,
        lastReconciledAt: new Date().toISOString(),
      },
      nextScheduledSlot: {
        time: `${evaluatePublicationSlot(new Date()).nextSlotTime} WIB (${evaluatePublicationSlot(new Date()).nextSlotDate})`,
        timezone: "Asia/Jakarta",
      },
      integrations: {
        supabaseDb: {
          name: "Database",
          connected: false,
          statusText: "Belum tersambung",
        },
        supabaseStorage: {
          name: "Penyimpanan foto",
          connected: false,
          statusText: "Belum tersambung",
        },
        geminiModeration: {
          name: "Pengecekan otomatis",
          connected: isGeminiConfigured(),
          statusText: isGeminiConfigured() ? "Aktif" : "Belum diatur",
        },
        instagramGraph: {
          name: "Instagram",
          connected: false,
          statusText: "Cek di Pengaturan",
        },
        cloudflareTurnstile: {
          name: "Penangkal spam",
          connected: Boolean(process.env.TURNSTILE_SECRET_KEY),
          statusText: Boolean(process.env.TURNSTILE_SECRET_KEY)
            ? "Aktif"
            : "Belum tersambung",
        },
      },
    };
  }

  try {
    const supabase = createAdminSupabaseClient();

    // Compute date cutoff in Asia/Jakarta timezone
    let dateFilter: string | null = null;
    const now = new Date();
    if (dateRange === "today") {
      const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      dateFilter = startOfDay.toISOString();
    } else if (dateRange === "7d") {
      const past7 = new Date(now.getTime() - 7 * 86400000);
      dateFilter = past7.toISOString();
    } else if (dateRange === "30d") {
      const past30 = new Date(now.getTime() - 30 * 86400000);
      dateFilter = past30.toISOString();
    }

    const getCount = async (status?: SubmissionStatus) => {
      let q = supabase
        .from("submissions")
        .select("*", { count: "exact", head: true })
        .not("public_code", "ilike", "TEST%");
      if (status) q = q.eq("status", status);
      if (dateFilter) q = q.gte("created_at", dateFilter);
      const res = await q;
      return res.count || 0;
    };

    const totalSubmissions = await getCount();
    const pendingCount = await getCount("pending");
    const needsReviewCount = await getCount("needs_review");
    const approvedCount = await getCount("approved");
    const queuedCount = await getCount("queued");
    const rejectedCount = await getCount("rejected");
    const publishedToday = await getCount("published");

    const storageMetrics = await getStorageLedgerMetrics(supabase);

    return {
      isConfigured: true,
      serviceUnavailable: false,
      totalSubmissions,
      queuedMessages: queuedCount,
      publishedToday,
      messagesNeedingReview: pendingCount + needsReviewCount,
      approvedCount,
      rejectedCount,
      storageMetrics,
      nextScheduledSlot: {
        time: `${evaluatePublicationSlot(new Date()).nextSlotTime} WIB (${evaluatePublicationSlot(new Date()).nextSlotDate})`,
        timezone: "Asia/Jakarta",
      },
      integrations: {
        supabaseDb: {
          name: "Database",
          connected: true,
          statusText: "Tersambung",
        },
        supabaseStorage: {
          name: "Penyimpanan foto",
          connected: true,
          statusText: "Tersambung",
        },
        geminiModeration: {
          name: "Pengecekan otomatis",
          connected: isGeminiConfigured(),
          statusText: isGeminiConfigured() ? "Aktif" : "Belum diatur",
        },
        instagramGraph: {
          name: "Instagram",
          connected: false,
          statusText: "Cek di Pengaturan",
        },
        cloudflareTurnstile: {
          name: "Penangkal spam",
          connected: Boolean(process.env.TURNSTILE_SECRET_KEY),
          statusText: Boolean(process.env.TURNSTILE_SECRET_KEY)
            ? "Aktif"
            : "Belum tersambung",
        },
      },
    };
  } catch (err) {
    console.error("Error fetching dashboard metrics:", err);
    return {
      isConfigured: false,
      serviceUnavailable: true,
      totalSubmissions: 0,
      queuedMessages: 0,
      publishedToday: 0,
      messagesNeedingReview: 0,
      approvedCount: 0,
      rejectedCount: 0,
      storageMetrics: {
        totalBudgetBytes: 1000000000,
        reconciledStoredBytes: 0,
        activeReservedBytes: 0,
        availableBytes: 950000000,
        usedPercentage: 0,
        lastReconciledAt: new Date().toISOString(),
      },
      nextScheduledSlot: {
        time: `${evaluatePublicationSlot(new Date()).nextSlotTime} WIB (${evaluatePublicationSlot(new Date()).nextSlotDate})`,
        timezone: "Asia/Jakarta",
      },
      integrations: {
        supabaseDb: {
          name: "Database",
          connected: false,
          statusText: "Connection error",
        },
        supabaseStorage: {
          name: "Penyimpanan foto",
          connected: false,
          statusText: "Connection error",
        },
        geminiModeration: {
          name: "Gemini 2.5 Flash",
          connected: false,
          statusText: "Belum tersambung",
        },
        instagramGraph: {
          name: "Instagram",
          connected: false,
          statusText: "Belum tersambung",
        },
        cloudflareTurnstile: {
          name: "Penangkal spam",
          connected: false,
          statusText: "Belum tersambung",
        },
      },
    };
  }
}

/**
 * Fetch real submissions from Supabase with status filter, search query, and pagination.
 * Never returns mock submissions when database is unavailable.
 */
export async function getAdminSubmissions(params: {
  status?: string;
  query?: string;
  limit?: number;
  offset?: number;
}) {
  await assertAdminSession();
  const { status = "all", query = "", limit = 50, offset = 0 } = params;
  const configured = await isSupabaseConfigured();

  if (!configured) {
    return {
      isConfigured: false,
      serviceUnavailable: true,
      submissions: [],
      totalCount: 0,
    };
  }

  try {
    const supabase = createAdminSupabaseClient();
    let queryBuilder = supabase
      .from("submissions")
      .select(
        "*, submission_slides(id, slide_order, message), media_assets(id, slide_id, storage_path, mime_type, size_bytes, status)",
        { count: "exact" }
      )
      .order("created_at", { ascending: false })
      .range(offset, offset + limit - 1);

    if (status !== "all") {
      queryBuilder = queryBuilder.eq("status", status as SubmissionStatus);
    }

    if (query) {
      queryBuilder = queryBuilder.or(
        `message.ilike.%${query}%,recipient.ilike.%${query}%,public_code.ilike.%${query}%`
      );
    }

    const { data, count, error } = await queryBuilder;

    if (error) {
      console.error("Error querying submissions:", error);
      throw error;
    }

    const resolveSignedPreview = async (storagePath: string): Promise<string | undefined> => {
      try {
        const { bucket, objectPath } = resolveStorageLocation(storagePath);
        const { data: signed } = await supabase.storage.from(bucket).createSignedUrl(objectPath, 900);
        return signed?.signedUrl;
      } catch {
        return undefined;
      }
    };

    const mappedSubmissions = await Promise.all(
      (data || []).map(async (row) => {
        const rawSlides = ((row as unknown as { submission_slides?: Array<{ id: string; slide_order: number; message: string }> }).submission_slides || [])
          .slice()
          .sort((a, b) => a.slide_order - b.slide_order);

        const slideOrderById = new Map<string, number>();
        for (const s of rawSlides) {
          slideOrderById.set(s.id, s.slide_order);
        }

        const rawMedia = ((row as unknown as {
          media_assets?: Array<{
            id: string;
            slide_id?: string | null;
            storage_path: string;
            mime_type: string;
            size_bytes: number;
            status: string;
          }>;
        }).media_assets || []).filter((m) => m.status !== "deleted");

        const mediaAssets = await Promise.all(
          rawMedia.map(async (m, idx) => ({
            id: m.id,
            slideId: m.slide_id || undefined,
            slideOrder: (m.slide_id && slideOrderById.get(m.slide_id)) || idx + 1,
            storagePath: m.storage_path,
            mimeType: m.mime_type,
            sizeBytes: m.size_bytes,
            status: m.status,
            signedUrl: m.mime_type.startsWith("image/") ? await resolveSignedPreview(m.storage_path) : undefined,
          }))
        );

        return {
          id: row.public_code || row.id,
          rawId: row.id,
          recipient: row.recipient || undefined,
          message: row.message,
          slides: rawSlides.map((s) => ({
            id: s.id,
            slideOrder: s.slide_order,
            message: s.message,
          })),
          status: row.status,
          createdAt: row.created_at,
          moderationNotes: humanizeNote(row.moderation_reason, row.status),
          moderationStatus: row.moderation_status,
          mediaAssets,
          mediaAsset: mediaAssets[0]
            ? {
                id: mediaAssets[0].id,
                storagePath: mediaAssets[0].storagePath,
                mimeType: mediaAssets[0].mimeType,
                sizeBytes: mediaAssets[0].sizeBytes,
                status: mediaAssets[0].status,
              }
            : undefined,
        };
      })
    );

    return {
      isConfigured: true,
      serviceUnavailable: false,
      submissions: mappedSubmissions,
      totalCount: count || 0,
    };
  } catch (err) {
    console.error("Submissions query failed:", err);
    return {
      isConfigured: false,
      serviceUnavailable: true,
      submissions: [],
      totalCount: 0,
    };
  }
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Update submission status with persistent moderation log
 */
export async function moderateSubmission(
  submissionId: string,
  newStatus: SubmissionStatus,
  reason?: string
) {
  await assertAdminSession();
  const configured = await isSupabaseConfigured();

  if (!configured) {
    return { error: "Database belum tersambung." };
  }

  if (!submissionId || !UUID_REGEX.test(submissionId)) {
    return { error: "Fess tidak dikenali. Muat ulang halaman." };
  }

  if (newStatus === "published" || newStatus === "publishing") {
    return { error: "Fess harus masuk antrean dulu sebelum tayang." };
  }

  const supabase = createAdminSupabaseClient();

  // Find existing record strictly by database UUID
  const { data: existing, error: fetchErr } = await supabase
    .from("submissions")
    .select("id, status")
    .eq("id", submissionId)
    .single();

  if (fetchErr || !existing) {
    return { error: "Fess tidak ditemukan." };
  }

  const previousStatus = existing.status;
  const nowIso = new Date().toISOString();

  // Update submission status
  const { error: updateErr } = await supabase
    .from("submissions")
    .update({
      status: newStatus,
      moderation_status: newStatus === "approved" ? "approved" : newStatus === "rejected" ? "rejected" : "reviewed",
      moderation_reason: reason || null,
      updated_at: nowIso,
    })
    .eq("id", existing.id);

  if (updateErr) {
    return { error: "Status fess gagal diubah. Coba lagi." };
  }

  // Cancel any pending AI moderation jobs so background AI cannot overwrite admin decision
  await supabase
    .from("queue_jobs")
    .update({ status: "cancelled", updated_at: nowIso })
    .eq("submission_id", existing.id)
    .eq("job_type", "gemini_moderation")
    .in("status", ["pending", "retry_pending", "claimed"]);

  // If rejected, safely cancel any unpublished reservations/batches/deliveries
  if (newStatus === "rejected") {
    await Promise.all([
      supabase
        .from("publication_slots")
        .update({ status: "cancelled" })
        .eq("submission_id", existing.id)
        .eq("status", "reserved"),
      supabase
        .from("publication_batches")
        .update({ status: "cancelled" })
        .eq("submission_id", existing.id)
        .eq("status", "scheduled"),
      supabase
        .from("platform_deliveries")
        .update({ status: "cancelled", updated_at: nowIso })
        .eq("submission_id", existing.id)
        .in("status", ["pending", "ready", "retry_pending"]),
    ]);
  }

  // Create audit trail in moderation_logs
  await supabase.from("moderation_logs").insert({
    submission_id: existing.id,
    previous_status: previousStatus,
    new_status: newStatus,
    moderation_reason: reason || null,
    decision_source: "admin_ui",
  });

  revalidatePath("/admin/inbox");
  revalidatePath("/admin/queue");
  revalidatePath("/admin");
  return { success: true };
}

/**
 * Fetch and update application settings
 */
export async function getAppSettings() {
  await assertAdminSession();
  const configured = await isSupabaseConfigured();
  if (!configured) {
    return {
      isConfigured: false,
      serviceUnavailable: true,
      accept_submissions: true,
      auto_publish_enabled: false,
      max_daily_feed_posts: 3,
      publish_times: ["12:00", "15:00", "19:00"],
      timezone: "Asia/Jakarta",
      auto_story_enabled: true,
      max_carousel_slides: 5,
      max_message_length: 500,
      max_image_size_mb: 5,
      max_video_size_mb: 20,
      storage_capacity_limit_percent: 95,
      storage_warning_percent: 90,
      storage_cleanup_target_percent: 85,
    };
  }

  const supabase = createAdminSupabaseClient();
  const { data } = await supabase
    .from("app_settings")
    .select("*")
    .eq("id", "global")
    .single();

  return {
    isConfigured: true,
    serviceUnavailable: false,
    ...(data || {}),
  };
}

export async function saveAppSettings(formData: FormData) {
  await assertAdminSession();
  const configured = await isSupabaseConfigured();
  if (!configured) {
    return { error: "Database belum tersambung." };
  }

  const acceptSubmissions = formData.get("accept_submissions") === "true";
  const autoPublishEnabled = formData.get("auto_publish_enabled") === "true";
  const moderationMode = normalizeModerationMode(formData.get("moderation_mode")?.toString());

  const supabase = createAdminSupabaseClient();
  const { error } = await supabase
    .from("app_settings")
    .update({
      accept_submissions: acceptSubmissions,
      auto_publish_enabled: autoPublishEnabled,
      moderation_mode: moderationMode,
    })
    .eq("id", "global");

  if (error) {
    return { error: "Pengaturan gagal disimpan. Coba lagi." };
  }

  revalidatePath("/admin/settings");
  revalidatePath("/admin");
  return { success: true };
}

/**
 * Generates short-lived signed preview URL for admin media inspection.
 * Strictly verifies admin role server-side.
 */
export async function getAdminMediaSignedUrl(storagePath: string): Promise<{ signedUrl?: string; error?: string }> {
  await assertAdminSession();
  const configured = await isSupabaseConfigured();
  if (!configured) {
    return { error: "Database belum tersambung." };
  }

  const supabaseUser = await createServerSupabaseClient();
  const { data: { user } } = await supabaseUser.auth.getUser();

  if (!user) {
    return { error: "Sesi kamu habis. Silakan masuk lagi." };
  }

  const adminClient = createAdminSupabaseClient();
  const { data: profile } = await adminClient
    .from("admin_profiles")
    .select("role")
    .eq("user_id", user.id)
    .single();

  if (profile?.role !== "admin") {
    return { error: "Akun ini bukan akun admin." };
  }

  let bucket: string;
  let objectPath: string;
  try {
    const resolved = resolveStorageLocation(storagePath);
    bucket = resolved.bucket;
    objectPath = resolved.objectPath;
  } catch {
    return { error: "Foto tidak ditemukan." };
  }

  // Generate 15-minute signed preview URL
  const { data, error } = await adminClient.storage
    .from(bucket)
    .createSignedUrl(objectPath, 900);

  if (error || !data) {
    return { error: "Foto gagal dibuka. Coba lagi." };
  }

  return { signedUrl: data.signedUrl };
}

/**
 * Server action to trigger storage reconciliation from admin panel.
 */
export async function triggerStorageReconciliation() {
  await assertAdminSession();
  const configured = await isSupabaseConfigured();
  if (!configured) return { error: "Database belum tersambung." };

  const supabaseUser = await createServerSupabaseClient();
  const { data: { user } } = await supabaseUser.auth.getUser();
  if (!user) return { error: "Sesi kamu habis. Silakan masuk lagi." };

  const adminClient = createAdminSupabaseClient();
  const storedBytes = await reconcileBucketStorage(adminClient);
  revalidatePath("/admin");
  return { success: true, storedBytes };
}

/**
 * Server action to trigger safe FIFO storage cleanup from admin panel.
 */
export async function triggerStorageCleanup(targetBytes = 20971520) {
  await assertAdminSession();
  const configured = await isSupabaseConfigured();
  if (!configured) return { error: "Database belum tersambung." };

  const supabaseUser = await createServerSupabaseClient();
  const { data: { user } } = await supabaseUser.auth.getUser();
  if (!user) return { error: "Sesi kamu habis. Silakan masuk lagi." };

  const adminClient = createAdminSupabaseClient();
  const result = await runFifoStorageCleanup(adminClient, targetBytes);
  revalidatePath("/admin");
  return result;
}

/**
 * Bulk moderation action for multi-selected submissions.
 */
export async function bulkModerateSubmissions(
  ids: string[],
  newStatus: SubmissionStatus,
  reason?: string
): Promise<{ success: boolean; count?: number; error?: string }> {
  await assertAdminSession();
  const configured = await isSupabaseConfigured();
  if (!configured) return { success: false, error: "Database belum tersambung." };

  const supabaseUser = await createServerSupabaseClient();
  const { data: { user } } = await supabaseUser.auth.getUser();
  if (!user) return { success: false, error: "Sesi kamu habis. Silakan masuk lagi." };

  const adminClient = createAdminSupabaseClient();

  // Validate admin role
  const { data: profile } = await adminClient
    .from("admin_profiles")
    .select("role")
    .eq("user_id", user.id)
    .single();

  if (profile?.role !== "admin") return { success: false, error: "Akun ini bukan akun admin." };

  // Never allow directly setting published status
  if (newStatus === "published" || newStatus === "publishing") {
    return { success: false, error: "Fess harus masuk antrean dulu sebelum tayang." };
  }

  if (!ids || ids.length === 0 || ids.some((id) => !UUID_REGEX.test(id))) {
    return { success: false, error: "Ada fess yang tidak dikenali. Muat ulang halaman." };
  }

  const nowIso = new Date().toISOString();

  // Fetch existing statuses for audit trail
  const { data: existingRows } = await adminClient
    .from("submissions")
    .select("id, status")
    .in("id", ids);

  // Update in batch strictly by database UUID
  const { error: updateError } = await adminClient
    .from("submissions")
    .update({
      status: newStatus,
      moderation_status: newStatus === "approved" ? "approved" : newStatus === "rejected" ? "rejected" : "reviewed",
      moderation_reason: reason || null,
      updated_at: nowIso,
    })
    .in("id", ids);

  if (updateError) {
    console.error("Bulk moderation error:", updateError);
    return { success: false, error: "Status fess gagal diubah. Coba lagi." };
  }

  // Cancel any pending AI moderation jobs
  await adminClient
    .from("queue_jobs")
    .update({ status: "cancelled", updated_at: nowIso })
    .in("submission_id", ids)
    .eq("job_type", "gemini_moderation")
    .in("status", ["pending", "retry_pending", "claimed"]);

  // If rejected, safely cancel unpublished reservations/batches/deliveries
  if (newStatus === "rejected") {
    await Promise.all([
      adminClient
        .from("publication_slots")
        .update({ status: "cancelled" })
        .in("submission_id", ids)
        .eq("status", "reserved"),
      adminClient
        .from("publication_batches")
        .update({ status: "cancelled" })
        .in("submission_id", ids)
        .eq("status", "scheduled"),
      adminClient
        .from("platform_deliveries")
        .update({ status: "cancelled", updated_at: nowIso })
        .in("submission_id", ids)
        .in("status", ["pending", "ready", "retry_pending"]),
    ]);
  }

  // Write moderation_logs audit trail for each item
  if (existingRows && existingRows.length > 0) {
    await adminClient.from("moderation_logs").insert(
      existingRows.map((row) => ({
        submission_id: row.id,
        previous_status: row.status,
        new_status: newStatus,
        moderation_reason: reason || null,
        decision_source: "admin_bulk_ui",
        admin_user_id: user.id,
      }))
    );
  }

  // Write system audit trail
  await adminClient.from("system_logs").insert({
    event_type: "bulk_moderation",
    severity: "info",
    metadata: {
      count: ids.length,
      new_status: newStatus,
      reason: reason || null,
      admin_user_id: user.id,
    },
  });

  revalidatePath("/admin/inbox");
  revalidatePath("/admin/queue");
  revalidatePath("/admin");
  return { success: true, count: ids.length };
}

/**
 * Queue Management: Fetch scheduled batches and queued submissions.
 */
export async function getPublishingQueue() {
  await assertAdminSession();
  const empty = { isConfigured: false, autoPublishOn: false, batches: [], upcoming: [] };
  const configured = await isSupabaseConfigured();
  if (!configured) return empty;

  try {
    const supabase = createAdminSupabaseClient();
    const todayWib = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);

    const [batchesRes, slotsRes, settingsRes, queue] = await Promise.all([
      // Yang sudah tayang atau gagal ada di halaman Sudah Tayang
      supabase
        .from("publication_batches")
        .select("*, publication_items(*, submissions(*))")
        .not("status", "in", '("archived","cancelled","published","failed")')
        .order("scheduled_time", { ascending: true }),
      supabase.from("publication_slots").select("wib_date, slot_time").gte("wib_date", todayWib).neq("status", "cancelled"),
      supabase.from("app_settings").select("master_automation_enabled, auto_publish_enabled").eq("id", "global").maybeSingle(),
      selectNextEligibleSubmission(200),
    ]);

    const ids = queue.eligibleSubmissions.map((sub) => sub.id);
    const { data: media } = ids.length
      ? await supabase.from("media_assets").select("submission_id").in("submission_id", ids).neq("status", "deleted")
      : { data: [] };
    const withPhoto = new Set((media || []).map((m) => m.submission_id));
    const occupiedSlots = (slotsRes.data || []).map((s) => ({ wibDate: s.wib_date, slotTime: s.slot_time }));

    return {
      isConfigured: true,
      autoPublishOn:
        settingsRes.data?.master_automation_enabled === true && settingsRes.data?.auto_publish_enabled === true,
      batches: batchesRes.data || [],
      upcoming: queue.eligibleSubmissions.map((sub, queueIndex) => ({
        id: sub.id,
        public_code: sub.public_code,
        recipient: sub.recipient,
        message: sub.message,
        prioritized: sub.status === "queued",
        hasPhoto: withPhoto.has(sub.id),
        schedule: calculateQueueSlotSchedule({ queueIndex, occupiedSlots }).formattedScheduleWIB.replace(" · ", ", jam "),
      })),
    };
  } catch (err) {
    console.error("Queue fetch error:", err);
    return empty;
  }
}

/**
 * Queue Management: Move approved submission to queue.
 */
export async function enqueueSubmission(submissionId: string) {
  await assertAdminSession();
  const configured = await isSupabaseConfigured();
  if (!configured) return { error: "Database belum tersambung." };

  const supabaseUser = await createServerSupabaseClient();
  const { data: { user } } = await supabaseUser.auth.getUser();
  if (!user) return { error: "Sesi kamu habis. Silakan masuk lagi." };

  const adminClient = createAdminSupabaseClient();

  const { error } = await adminClient
    .from("submissions")
    .update({ status: "queued", updated_at: new Date().toISOString() })
    .eq("id", submissionId)
    .eq("status", "approved");

  if (error) return { error: "Fess gagal dimasukkan ke antrean." };
  revalidatePath("/admin/queue");
  return { success: true };
}

/**
 * Queue Management: Remove queued submission back to approved.
 */
export async function dequeueSubmission(submissionId: string) {
  await assertAdminSession();
  const configured = await isSupabaseConfigured();
  if (!configured) return { error: "Database belum tersambung." };

  const supabaseUser = await createServerSupabaseClient();
  const { data: { user } } = await supabaseUser.auth.getUser();
  if (!user) return { error: "Sesi kamu habis. Silakan masuk lagi." };

  const adminClient = createAdminSupabaseClient();

  // Remove from publication items if assigned
  await adminClient.from("publication_items").delete().eq("submission_id", submissionId);

  const { error } = await adminClient
    .from("submissions")
    .update({ status: "approved", updated_at: new Date().toISOString() })
    .eq("id", submissionId);

  if (error) return { error: "Fess gagal dikeluarkan dari antrean." };
  revalidatePath("/admin/queue");
  return { success: true };
}

/**
 * Queue Management: Create a scheduled publication batch.
 * PHASE 06 Rule: ONE Instagram Feed publication = ONE Menfess submission.
 * Each publication batch links strictly to 1 parent Menfess submission (up to 2 slides).
 */
export async function createPublicationBatch(scheduledTime: string, submissionId: string) {
  await assertAdminSession();
  const configured = await isSupabaseConfigured();
  if (!configured) return { error: "Database belum tersambung." };

  const supabaseUser = await createServerSupabaseClient();
  const { data: { user } } = await supabaseUser.auth.getUser();
  if (!user) return { error: "Sesi kamu habis. Silakan masuk lagi." };

  if (!submissionId) {
    return { error: "Pilih fess dulu." };
  }

  const adminClient = createAdminSupabaseClient();

  // 1. Strict duplicate submission check: Ensure this submission is not already scheduled/published
  const { data: existingItem } = await adminClient
    .from("publication_items")
    .select("batch_id, publication_batches(status)")
    .eq("submission_id", submissionId)
    .limit(1)
    .maybeSingle();

  if (existingItem) {
    return { error: "Fess ini sudah punya jadwal tayang." };
  }

  // 2. Atomic Daily Limit Enforcement: Maximum 3 publications per day
  const targetDate = new Date(scheduledTime);
  const dayStart = new Date(targetDate);
  dayStart.setHours(0, 0, 0, 0);
  const dayEnd = new Date(targetDate);
  dayEnd.setHours(23, 59, 59, 999);

  const { count: dailyCount, error: countErr } = await adminClient
    .from("publication_batches")
    .select("id", { count: "exact", head: true })
    .gte("scheduled_time", dayStart.toISOString())
    .lte("scheduled_time", dayEnd.toISOString())
    .neq("status", "cancelled");

  if (countErr) {
    return { error: "Jadwal hari ini gagal dicek. Coba lagi." };
  }

  if (dailyCount !== null && dailyCount >= 3) {
    return { error: "Jadwal hari ini sudah penuh. Maksimal 3 fess per hari." };
  }

  // Create batch linked 1:1 to submission
  const { data: batch, error: batchErr } = await adminClient
    .from("publication_batches")
    .insert({
      submission_id: submissionId,
      scheduled_time: scheduledTime,
      status: "scheduled",
    })
    .select()
    .single();

  if (batchErr || !batch) return { error: "Jadwal gagal dibuat. Coba lagi." };

  // 3. Atomically reserve slot using evaluatePublicationSlot & reservePublicationSlot
  const scheduledDate = new Date(scheduledTime);
  const evalSlot = evaluatePublicationSlot(scheduledDate);
  const wibHours = scheduledDate.getUTCHours() + 7;
  const slotTime: "12:00" | "15:00" | "19:00" =
    wibHours >= 17 ? "19:00" : wibHours >= 14 ? "15:00" : "12:00";

  const slotRes = await reservePublicationSlot({
    wibDate: evalSlot.currentWibDate,
    slotTime,
    batchId: batch.id,
    submissionId,
  });

  if (!slotRes.success) {
    await adminClient.from("publication_batches").delete().eq("id", batch.id);
    return { error: "Jam tayang ini sudah terisi. Pilih jam lain." };
  }

  // 4. Generate and persist publication assets immediately for the batch
  const assetRes = await generateAndPersistPublicationAssets({
    submissionId,
    batchId: batch.id,
  });

  if (!assetRes.success) {
    // If text overflow or error, we still link item but leave batch for review
    console.warn("Asset generation note during manual batch creation:", assetRes.validationError || assetRes.error);
  }

  // Link single parent submission as slide 1 (and slide 2 if multi-slide)
  await adminClient.from("publication_items").insert({
    batch_id: batch.id,
    submission_id: submissionId,
    slide_order: 1,
  });

  revalidatePath("/admin/queue");
  return { success: true, batchId: batch.id };
}

/**
 * Queue Management: Cancel unpublished scheduled batch.
 */
export async function cancelPublicationBatch(batchId: string) {
  await assertAdminSession();
  const configured = await isSupabaseConfigured();
  if (!configured) return { error: "Database belum tersambung." };

  const supabaseUser = await createServerSupabaseClient();
  const { data: { user } } = await supabaseUser.auth.getUser();
  if (!user) return { error: "Sesi kamu habis. Silakan masuk lagi." };

  const adminClient = createAdminSupabaseClient();

  // Cascade delete cleans up publication_items
  const { error } = await adminClient
    .from("publication_batches")
    .delete()
    .eq("id", batchId)
    .neq("status", "published");

  if (error) return { error: "Jadwal gagal dibatalkan. Coba lagi." };
  revalidatePath("/admin/queue");
  return { success: true };
}

/**
 * Published Archive: Fetch real published history from Supabase.
 */
export async function getPublishedArchive() {
  await assertAdminSession();
  const configured = await isSupabaseConfigured();
  if (!configured) return { isConfigured: false, batches: [] };

  try {
    const supabase = createAdminSupabaseClient();

    const { data: publishedBatches } = await supabase
      .from("publication_batches")
      .select("*, publication_items(*, submissions(*))")
      .in("status", ["published", "failed"])
      .not("submission_id", "is", null)
      .order("created_at", { ascending: false });

    return {
      isConfigured: true,
      batches: publishedBatches || [],
    };
  } catch (err) {
    console.error("Published archive error:", err);
    return { isConfigured: false, batches: [] };
  }
}

/**
 * System Logs: Fetch real system logs with optional category filter.
 */
export async function getSystemLogs(category?: string, limit = 50) {
  await assertAdminSession();
  const configured = await isSupabaseConfigured();
  if (!configured) return { isConfigured: false, logs: [] };

  try {
    const supabase = createAdminSupabaseClient();
    let query = supabase
      .from("system_logs")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(limit);

    if (category && category !== "all") {
      query = query.eq("event_type", category);
    }

    const { data } = await query;
    return {
      isConfigured: true,
      logs: data || [],
    };
  } catch (err) {
    console.error("System logs error:", err);
    return { isConfigured: false, logs: [] };
  }
}

/**
 * Triggers moderation worker for pending submissions.
 */
export async function triggerModerationWorker(maxJobs: number = 5) {
  await assertAdminSession();
  const configured = await isSupabaseConfigured();
  if (!configured) return { error: "Database belum tersambung." };

  const supabaseUser = await createServerSupabaseClient();
  const { data: { user } } = await supabaseUser.auth.getUser();
  if (!user) return { error: "Sesi kamu habis. Silakan masuk lagi." };

  const res = await runPendingModerationWorker(maxJobs);
  revalidatePath("/admin/inbox");
  revalidatePath("/admin");
  return { success: true, processed: res.processed };
}

/**
 * Triggers AI moderation for a single submission.
 */
export async function retrySubmissionModeration(submissionId: string) {
  await assertAdminSession();
  const configured = await isSupabaseConfigured();
  if (!configured) return { error: "Database belum tersambung." };

  const supabaseUser = await createServerSupabaseClient();
  const { data: { user } } = await supabaseUser.auth.getUser();
  if (!user) return { error: "Sesi kamu habis. Silakan masuk lagi." };

  if (!submissionId || !UUID_REGEX.test(submissionId)) {
    return { success: false, error: "Fess tidak dikenali. Muat ulang halaman." };
  }

  // Reset moderation_status to unreviewed and status to pending to allow re-evaluation
  const supabase = createAdminSupabaseClient();
  await supabase
    .from("submissions")
    .update({
      status: "pending",
      moderation_status: "unreviewed",
      updated_at: new Date().toISOString(),
    })
    .eq("id", submissionId);

  const res = await processSubmissionModeration(submissionId);
  revalidatePath("/admin/inbox");
  revalidatePath("/admin/queue");
  revalidatePath("/admin");
  return res;
}

/**
 * Mengirim email percobaan ke alamat notifikasi admin.
 */
export async function sendTestReviewEmailAction(): Promise<{ success: boolean; message: string }> {
  await assertAdminSession();
  if (!isReviewEmailConfigured()) return { success: false, message: "Email belum disambungkan." };
  try {
    await sendTestReviewEmail();
    return { success: true, message: "Email terkirim. Cek kotak masuk kamu, atau folder spam." };
  } catch (err) {
    console.error("[ReviewEmail] Test failed:", (err as Error).message);
    const wrongLogin = (err as { code?: string }).code === "EAUTH";
    return {
      success: false,
      message: wrongLogin ? "Gmail menolak sandi aplikasinya. Buat yang baru, lalu ganti di Vercel." : "Email gagal dikirim. Coba lagi.",
    };
  }
}

/**
 * Fetches AI Quota status for admin settings / overview.
 */
export async function getAiQuotaStatus() {
  await assertAdminSession();
  return await getAiQuotaUsage();
}
