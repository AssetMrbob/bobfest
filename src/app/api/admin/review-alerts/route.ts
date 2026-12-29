import { NextResponse } from "next/server";
import { assertAdminSession } from "@/lib/security/admin-auth";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

// Pengecekan otomatis jalan tiap 5 menit. Lewat dari ini berarti fess-nya tertahan.
const STUCK_AFTER_MINUTES = 30;
const MAX_ITEMS = 20;

export async function GET() {
  try {
    await assertAdminSession();
  } catch {
    return NextResponse.json({ error: "Silakan masuk lagi." }, { status: 401 });
  }

  const supabase = createAdminSupabaseClient();
  const stuckBefore = new Date(Date.now() - STUCK_AFTER_MINUTES * 60 * 1000).toISOString();
  const columns = "id, public_code, message, status, moderation_status, created_at, updated_at";

  const [review, stuck] = await Promise.all([
    supabase
      .from("submissions")
      .select(columns, { count: "exact" })
      .eq("status", "needs_review")
      .order("updated_at", { ascending: false })
      .limit(MAX_ITEMS),
    supabase
      .from("submissions")
      .select(columns, { count: "exact" })
      .eq("status", "pending")
      .lt("created_at", stuckBefore)
      .not("public_code", "ilike", "TEST%")
      .order("created_at", { ascending: false })
      .limit(MAX_ITEMS),
  ]);

  if (review.error || stuck.error) {
    console.error("Review alerts query failed:", review.error || stuck.error);
    return NextResponse.json({ error: "Gagal memuat notifikasi." }, { status: 500 });
  }

  const items = [
    ...(review.data || []).map((row) => ({
      key: `${row.id}:${row.updated_at}`,
      code: row.public_code || "Fess",
      message: row.message.slice(0, 120),
      status: "needs_review" as const,
      at: row.updated_at,
      // Ditandai sendiri oleh admin, jadi tidak perlu diberi tahu lagi.
      silent: row.moderation_status === "reviewed",
    })),
    ...(stuck.data || []).map((row) => ({
      key: `${row.id}:pending`,
      code: row.public_code || "Fess",
      message: row.message.slice(0, 120),
      status: "pending" as const,
      at: row.created_at,
      silent: false,
    })),
  ];

  return NextResponse.json(
    { count: (review.count || 0) + (stuck.count || 0), items },
    { headers: { "Cache-Control": "no-store" } }
  );
}
