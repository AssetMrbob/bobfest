import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { DistributedLockManager } from "@/lib/publishing/distributed-lock";
import { executeMultiPlatformPublishing } from "@/lib/publishing/multi-platform-orchestrator";
import { generateAndPersistPublicationAssets } from "@/lib/rendering/publication-asset-generator";

export interface RepublishResult {
  success: boolean;
  message: string;
  permalink?: string;
  oldPermalink?: string;
}

/**
 * Membuat ulang gambar dan caption, lalu langsung mengunggahnya ke Instagram.
 * Threads tidak diunggah lagi kalau sebelumnya sudah berhasil.
 * Memakai kunci yang sama dengan jadwal otomatis supaya tidak pernah tayang dobel.
 */
export async function republishBatch(batchId: string): Promise<RepublishResult> {
  const lockOwner = DistributedLockManager.getWorkerId();
  const lock = await DistributedLockManager.acquireLock("lock:main_worker", 240, lockOwner);
  if (!lock.acquired) {
    return { success: false, message: "Sistem sedang menayangkan fess lain. Coba lagi beberapa menit." };
  }

  try {
    const supabase = createAdminSupabaseClient();
    const { data: batch } = await supabase
      .from("publication_batches")
      .select("id, submission_id, status, permalink")
      .eq("id", batchId)
      .maybeSingle();

    if (!batch?.submission_id || !["published", "failed"].includes(batch.status)) {
      return { success: false, message: "Postingan ini tidak bisa diunggah ulang." };
    }

    const { data: submission } = await supabase
      .from("submissions")
      .select("id, public_code, status")
      .eq("id", batch.submission_id)
      .maybeSingle();
    if (!submission || !["approved", "queued", "published"].includes(submission.status)) {
      return { success: false, message: "Fess ini belum disetujui. Setujui dulu di Fess Masuk." };
    }

    const assets = await generateAndPersistPublicationAssets({
      submissionId: submission.id,
      batchId: batch.id,
      publicationTimestamp: new Date(),
    });
    if (!assets.success) {
      console.error("[Republish] Asset generation failed:", assets.validationError || assets.error);
      return { success: false, message: "Gambarnya gagal dibuat. Tidak ada yang diunggah." };
    }

    const resetAt = new Date().toISOString();
    const [captionReset, deliveryReset] = await Promise.all([
      supabase.from("publication_batches").update({ caption: null }).eq("id", batch.id),
      supabase
        .from("platform_deliveries")
        .update({ status: "pending", container_id: null, published_media_id: null, permalink: null, updated_at: resetAt })
        .eq("batch_id", batch.id)
        .eq("platform", "instagram"),
    ]);
    if (captionReset.error || deliveryReset.error) {
      console.error("[Republish] Reset failed:", captionReset.error || deliveryReset.error);
      return { success: false, message: "Gagal menyiapkan unggahan. Coba lagi." };
    }

    const report = await executeMultiPlatformPublishing({ batchId: batch.id });
    const feed = report.deliveries.find((d) => d.publicationType === "feed");
    const failed = report.deliveries.filter((d) => d.status === "failed");
    if (failed.length > 0) console.error("[Republish] Failed deliveries:", failed);

    await supabase.from("system_logs").insert({
      event_type: "fess_republished",
      severity: feed?.status === "published" ? "info" : "error",
      metadata: {
        public_code: submission.public_code,
        batch_id: batch.id,
        success: feed?.status === "published",
        old_permalink: batch.permalink,
      },
    });

    if (feed?.status !== "published") {
      return { success: false, message: "Instagram menolak unggahannya. Coba lagi beberapa menit." };
    }

    const storyFailed = failed.some((d) => d.publicationType === "story");
    const threadsFailed = failed.some((d) => d.platform === "threads");
    const problems = [storyFailed && "Story", threadsFailed && "Threads"].filter(Boolean).join(" dan ");
    return {
      success: true,
      message: problems ? `Postingan sudah tayang, tapi ${problems} gagal.` : "Postingan baru sudah tayang.",
      permalink: feed.permalink,
      oldPermalink: batch.permalink || undefined,
    };
  } catch (err) {
    console.error("[Republish] Unexpected failure:", err);
    return { success: false, message: "Gagal mengunggah ulang. Cek Instagram dulu sebelum mencoba lagi." };
  } finally {
    await DistributedLockManager.releaseLock("lock:main_worker", lockOwner, lock.fencingToken);
  }
}
