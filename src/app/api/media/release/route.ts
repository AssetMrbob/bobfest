import { NextRequest, NextResponse } from "next/server";
import { getClientHmac } from "@/lib/security/rate-limit";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { getBucketForMediaType } from "@/lib/storage/storage-manager";

/**
 * Safely releases an unused storage reservation when a user removes or replaces
 * a pending attachment before submitting. Only releases 'reserved' records belonging
 * to the same client HMAC.
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid request." }, { status: 400 });
    }

    const { reservationToken, storagePath } = body as {
      reservationToken?: string;
      storagePath?: string;
    };

    if (!reservationToken || typeof reservationToken !== "string") {
      return NextResponse.json({ error: "Missing reservation token." }, { status: 400 });
    }

    const forwardedFor = request.headers.get("x-forwarded-for") || "";
    const ip = forwardedFor.split(",")[0].trim() || "127.0.0.1";
    const userAgent = request.headers.get("user-agent") || "unknown";
    const clientHmac = getClientHmac(ip, userAgent);

    const supabase = createAdminSupabaseClient();
    const { data: asset } = await supabase
      .from("storage_reservations")
      .select("id, status, client_hash, storage_path, media_type")
      .eq("reservation_token", reservationToken)
      .maybeSingle();

    if (!asset || asset.status !== "reserved" || asset.client_hash !== clientHmac) {
      return NextResponse.json({ success: true, released: false });
    }

    if (storagePath && asset.storage_path === storagePath) {
      const bucket = getBucketForMediaType(asset.media_type);
      await supabase.storage.from(bucket).remove([storagePath]).catch(() => {});
    }

    await supabase.rpc("release_storage_reservation_atomic", {
      p_token: reservationToken,
    });

    return NextResponse.json({ success: true, released: true });
  } catch (err) {
    console.error("Release media reservation error:", err);
    return NextResponse.json({ success: false }, { status: 500 });
  }
}
