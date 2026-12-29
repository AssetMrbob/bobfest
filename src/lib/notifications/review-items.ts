import { createAdminSupabaseClient } from "@/lib/supabase/admin";

// Pengecekan otomatis jalan tiap 5 menit. Lewat dari ini berarti fess-nya tertahan.
const STUCK_AFTER_MINUTES = 30;

/** Fess yang butuh keputusan admin, dipakai lonceng di dashboard dan email. */
export async function fetchReviewItems(limit: number) {
  const supabase = createAdminSupabaseClient();
  const stuckBefore = new Date(Date.now() - STUCK_AFTER_MINUTES * 60 * 1000).toISOString();
  const columns = "id, public_code, message, status, moderation_status, moderation_reason, created_at, updated_at";

  const [review, stuck] = await Promise.all([
    supabase
      .from("submissions")
      .select(columns, { count: "exact" })
      .eq("status", "needs_review")
      .order("updated_at", { ascending: false })
      .limit(limit),
    supabase
      .from("submissions")
      .select(columns, { count: "exact" })
      .eq("status", "pending")
      .lt("created_at", stuckBefore)
      .not("public_code", "ilike", "TEST%")
      .order("created_at", { ascending: false })
      .limit(limit),
  ]);

  const error = review.error || stuck.error;
  if (error) throw new Error(`Review items query failed: ${error.message}`);
  return {
    review: review.data || [],
    stuck: stuck.data || [],
    count: (review.count || 0) + (stuck.count || 0),
  };
}
