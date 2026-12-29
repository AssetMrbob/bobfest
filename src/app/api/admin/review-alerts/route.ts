import { NextResponse } from "next/server";
import { assertAdminSession } from "@/lib/security/admin-auth";
import { fetchReviewItems } from "@/lib/notifications/review-items";

const MAX_ITEMS = 20;

export async function GET() {
  try {
    await assertAdminSession();
  } catch {
    return NextResponse.json({ error: "Silakan masuk lagi." }, { status: 401 });
  }

  try {
    const { review, stuck, count } = await fetchReviewItems(MAX_ITEMS);
    const items = [
      ...review.map((row) => ({
        key: `${row.id}:${row.updated_at}`,
        code: row.public_code || "Fess",
        message: row.message.slice(0, 120),
        status: "needs_review" as const,
        at: row.updated_at,
        // Ditandai sendiri oleh admin, jadi tidak perlu diberi tahu lagi.
        silent: row.moderation_status === "reviewed",
      })),
      ...stuck.map((row) => ({
        key: `${row.id}:pending`,
        code: row.public_code || "Fess",
        message: row.message.slice(0, 120),
        status: "pending" as const,
        at: row.created_at,
        silent: false,
      })),
    ];
    return NextResponse.json({ count, items }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[ReviewAlerts]", err);
    return NextResponse.json({ error: "Gagal memuat notifikasi." }, { status: 500 });
  }
}
