import { NextRequest, NextResponse } from "next/server";
import { createHash } from "crypto";
import {
  validateAndNormalizeContent,
  generatePublicCode,
} from "@/lib/security/content-filter";
import {
  getClientHmac,
  checkRateLimitPersistent,
  checkIdempotencyPersistent,
  setIdempotencyPersistent,
} from "@/lib/security/rate-limit";
import { verifyTurnstileToken } from "@/lib/security/turnstile";
import { consumeUploadSessionForSubmission } from "@/lib/security/upload-auth";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { generateTrackingToken, hashTrackingToken } from "@/lib/security/tracking-token";
import { estimatePublicationSchedule } from "@/lib/publishing/queue-estimator";

interface IncomingMediaAttachment {
  reservationToken: string;
  storagePath: string;
  mimeType: string;
  mediaType?: string;
}

interface IncomingSlide {
  slideOrder: number;
  message: string;
  mediaAttachment?: IncomingMediaAttachment;
}

export async function POST(request: NextRequest) {
  try {
    // 1. Verify database configuration; fail closed with 503 if unconfigured
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const secretKey =
      process.env.SUPABASE_SECRET_KEY ||
      process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !secretKey || supabaseUrl.includes("placeholder") || supabaseUrl.includes("your-project")) {
      return NextResponse.json(
        { error: "Layanan sedang tidak tersedia. Silakan coba beberapa saat lagi." },
        { status: 503 }
      );
    }

    // 2. Request payload size check (max 10KB)
    const contentLength = request.headers.get("content-length");
    if (contentLength && parseInt(contentLength, 10) > 10240) {
      return NextResponse.json(
        { error: "Ukuran pesan terlalu besar." },
        { status: 413 }
      );
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { error: "Format data tidak valid. Silakan muat ulang halaman." },
        { status: 400 }
      );
    }

    const { message, recipient, turnstileToken, uploadSessionToken, idempotencyKey, mediaAttachment, slides } = body;

    const rawSlides: IncomingSlide[] = Array.isArray(slides) && slides.length > 0
      ? slides
      : [{ slideOrder: 1, message: String(message || ""), mediaAttachment }];

    if (rawSlides.length > 2) {
      return NextResponse.json(
        { error: "Maksimal 2 slide untuk setiap Fess." },
        { status: 400 }
      );
    }

    // Validate media attachment shapes on all slides upfront (CPU-only)
    for (let i = 0; i < rawSlides.length; i++) {
      const m = rawSlides[i].mediaAttachment;
      if (m) {
        if (typeof m !== "object" || !m.reservationToken || !m.storagePath || !m.mimeType) {
          return NextResponse.json(
            { error: `Lampiran foto pada slide ${i + 1} tidak valid. Silakan unggah ulang.` },
            { status: 400 }
          );
        }
      }
    }

    // 3. Content Validation & Normalization (pure CPU, <1ms)
    const validatedSlides: Array<{
      slideOrder: number;
      normalizedMessage: string;
      mediaAttachment?: IncomingMediaAttachment;
    }> = [];

    let combinedMessage = "";

    for (let i = 0; i < rawSlides.length; i++) {
      const s = rawSlides[i];
      const sCheck = validateAndNormalizeContent(s.message, recipient);
      if (!sCheck.valid) {
        return NextResponse.json(
          { error: `Slide ${i + 1}: ${sCheck.rejectionReason}` },
          { status: 400 }
        );
      }
      validatedSlides.push({
        slideOrder: i + 1,
        normalizedMessage: sCheck.normalizedMessage,
        mediaAttachment: s.mediaAttachment,
      });
      combinedMessage += (combinedMessage ? "\n---\n" : "") + sCheck.normalizedMessage;
    }

    const firstSlideNormalized = validatedSlides[0].normalizedMessage;
    const normalizedRecipient = validateAndNormalizeContent(firstSlideNormalized, recipient).normalizedRecipient;

    // 4. Client identification (HMAC-SHA256 with server secret, never storing raw IP)
    const forwardedFor = request.headers.get("x-forwarded-for") || "";
    const ip = forwardedFor.split(",")[0].trim() || "127.0.0.1";
    const userAgent = request.headers.get("user-agent") || "unknown";
    const clientHmac = getClientHmac(ip, userAgent);

    const effectiveIdempotencyKey =
      typeof idempotencyKey === "string" && idempotencyKey.length > 0
        ? idempotencyKey
        : createHash("sha256")
            .update(`${clientHmac}:${combinedMessage}:${normalizedRecipient || ""}`)
            .digest("hex");

    const supabase = createAdminSupabaseClient();

    const hasMediaInSlides = validatedSlides.some((s) => Boolean(s.mediaAttachment));

    // 5. Concurrent Pre-Checks: Rate Limit, Security Verification, Idempotency, App Settings
    const [rateLimit, turnstileCheck, existingPublicCode, settingsRes] = await Promise.all([
      checkRateLimitPersistent(supabase, clientHmac, 5, 10),
      turnstileToken || !hasMediaInSlides || !uploadSessionToken
        ? verifyTurnstileToken(turnstileToken, ip)
        : consumeUploadSessionForSubmission(supabase, uploadSessionToken, clientHmac),
      checkIdempotencyPersistent(supabase, effectiveIdempotencyKey),
      supabase
        .from("app_settings")
        .select("accept_submissions, max_message_length")
        .eq("id", "global")
        .maybeSingle(),
    ]);

    if (!rateLimit.success) {
      return NextResponse.json(
        {
          error: `Terlalu banyak pengiriman. Mohon tunggu ${rateLimit.resetSeconds} detik sebelum mencoba lagi.`,
        },
        {
          status: 429,
          headers: {
            "Retry-After": rateLimit.resetSeconds.toString(),
          },
        }
      );
    }

    if (!turnstileCheck.success) {
      return NextResponse.json(
        { error: "Verifikasi keamanan gagal atau kedaluwarsa. Silakan centang ulang verifikasi." },
        { status: 403 }
      );
    }

    if (existingPublicCode) {
      return NextResponse.json({
        success: true,
        publicCode: existingPublicCode,
        trackingToken: null,
        status: "pending",
        message: "Fess kamu sudah masuk dan sedang diperiksa.",
        isDuplicate: true,
      });
    }

    const settings = settingsRes.data;
    if (settings && !settings.accept_submissions) {
      return NextResponse.json(
        { error: "Pengiriman Fess sedang ditutup sementara oleh admin." },
        { status: 503 }
      );
    }

    const publicCode = generatePublicCode();
    const rawTrackingToken = generateTrackingToken();
    const trackingTokenHash = hashTrackingToken(rawTrackingToken);

    // 6. Persist submission row (with rollout-safe fallback if tracking_token_hash not yet migrated)
    const insertPayload = {
      public_code: publicCode,
      recipient: normalizedRecipient || null,
      message: firstSlideNormalized,
      status: "pending" as const,
      moderation_status: "unreviewed",
      tracking_token_hash: trackingTokenHash,
    };

    let trackingTokenPersisted = true;
    let { data: inserted, error: dbError } = await supabase
      .from("submissions")
      .insert(insertPayload)
      .select("id, public_code, created_at")
      .single();

    if (dbError && dbError.message && dbError.message.includes("tracking_token_hash")) {
      trackingTokenPersisted = false;
      const fallback = await supabase
        .from("submissions")
        .insert({
          public_code: publicCode,
          recipient: normalizedRecipient || null,
          message: firstSlideNormalized,
          status: "pending" as const,
          moderation_status: "unreviewed",
        })
        .select("id, public_code, created_at")
        .single();
      inserted = fallback.data;
      dbError = fallback.error;
    }

    if (dbError || !inserted) {
      console.error("Database submission error:", dbError);
      return NextResponse.json(
        { error: "Gagal menyimpan Fess. Silakan coba beberapa saat lagi." },
        { status: 500 }
      );
    }

    // 7. Batch insert slides in a single query
    const slideIdByOrder = new Map<number, string>();
    try {
      const { data: insertedSlides } = await supabase
        .from("submission_slides")
        .insert(
          validatedSlides.map((s) => ({
            submission_id: inserted.id,
            slide_order: s.slideOrder,
            message: s.normalizedMessage,
          }))
        )
        .select("id, slide_order");

      if (insertedSlides) {
        for (const row of insertedSlides) {
          slideIdByOrder.set(row.slide_order, row.id);
        }
      }
    } catch (slideErr) {
      console.warn("Non-fatal slide batch persistence notice:", slideErr);
    }

    // 8. Verify & finalize media attachments concurrently per slide (fail-closed with rollback)
    const slidesWithMedia = validatedSlides.filter((s) => Boolean(s.mediaAttachment));
    if (slidesWithMedia.length > 0) {
      try {
        const mediaResults = await Promise.all(
          slidesWithMedia.map(async (s) => {
            const m = s.mediaAttachment!;
            const targetBucket = m.mediaType === "video" ? "bobfess-videos" : "bobfess-images";
            const folder = m.storagePath.split("/").slice(0, -1).join("/");
            const fileName = m.storagePath.split("/").pop();

            const { data: objectMeta, error: metaError } = await supabase.storage
              .from(targetBucket)
              .list(folder, { search: fileName });

            const targetFile = objectMeta?.[0];
            const actualBytes = targetFile?.metadata?.size;

            if (metaError || !targetFile || !actualBytes || actualBytes <= 0) {
              await supabase.rpc("release_storage_reservation_atomic", {
                p_token: m.reservationToken,
              });
              return { ok: false, error: "Foto lampiran tidak ditemukan. Silakan unggah ulang." };
            }

            const { data: finalizeData, error: finalizeErr } = await supabase.rpc(
              "finalize_storage_reservation_atomic",
              {
                p_token: m.reservationToken,
                p_actual_bytes: actualBytes,
              }
            );

            if (finalizeErr || !finalizeData?.[0]?.success) {
              await supabase.storage.from(targetBucket).remove([m.storagePath]);
              return { ok: false, error: "Foto lampiran gagal diverifikasi. Silakan unggah ulang." };
            }

            return {
              ok: true,
              assetRow: {
                submission_id: inserted.id,
                slide_id: slideIdByOrder.get(s.slideOrder) || null,
                storage_path: `${targetBucket}/${m.storagePath}`,
                mime_type: m.mimeType,
                size_bytes: actualBytes,
                status: "pending",
              },
            };
          })
        );

        const failedMedia = mediaResults.find((r) => !r.ok);
        if (failedMedia) {
          await supabase.from("submissions").delete().eq("id", inserted.id);
          return NextResponse.json(
            { error: failedMedia.error },
            { status: 400 }
          );
        }

        const validAssetRows = mediaResults
          .map((r) => r.assetRow)
          .filter((r): r is NonNullable<typeof r> => Boolean(r));

        if (validAssetRows.length > 0) {
          const { error: mediaDbErr } = await supabase.from("media_assets").insert(validAssetRows);
          if (mediaDbErr) {
            console.error("Failed to link media asset record:", mediaDbErr);
            await supabase.from("submissions").delete().eq("id", inserted.id);
            return NextResponse.json(
              { error: "Gagal menyimpan lampiran foto. Silakan coba lagi." },
              { status: 500 }
            );
          }
        }
      } catch (mediaErr) {
        console.error("Media finalization error:", mediaErr);
        await supabase.from("submissions").delete().eq("id", inserted.id);
        return NextResponse.json(
          { error: "Gagal memproses lampiran foto. Silakan coba lagi." },
          { status: 500 }
        );
      }
    }

    // 9. Enqueue durable background moderation job, persist idempotency, log, and estimate schedule concurrently
    // NOTE: Gemini AI moderation is intentionally NOT awaited on the submission critical path.
    const [, , , estimateRes] = await Promise.all([
      setIdempotencyPersistent(supabase, effectiveIdempotencyKey, inserted.public_code, 60),
      supabase.from("system_logs").insert({
        event_type: "submission_created",
        severity: "info",
        metadata: {
          public_code: inserted.public_code,
          recipient_present: Boolean(normalizedRecipient),
          slide_count: validatedSlides.length,
          has_media: slidesWithMedia.length > 0,
        },
      }),
      supabase.from("queue_jobs").insert({
        job_type: "gemini_moderation",
        submission_id: inserted.id,
        status: "pending",
        priority: 10,
        payload: {
          public_code: inserted.public_code,
          has_media: slidesWithMedia.length > 0,
        },
      }),
      estimatePublicationSchedule(inserted.id).catch((estErr) => {
        console.warn("Non-fatal queue estimate notice:", estErr);
        return null;
      }),
    ]);

    const estimatedSchedule = estimateRes
      ? {
          wibDate: estimateRes.wibDate,
          slotTime: estimateRes.slotTime,
          formattedWib: estimateRes.formattedScheduleWIB,
          isConfirmed: estimateRes.isConfirmed,
        }
      : null;

    return NextResponse.json({
      success: true,
      publicCode: inserted.public_code,
      trackingToken: trackingTokenPersisted ? rawTrackingToken : null,
      status: "pending",
      moderationStatus: "unreviewed",
      estimatedSchedule,
      message: "Fess berhasil dikirim!",
    });
  } catch (err) {
    console.error("Unexpected submission error:", err);
    return NextResponse.json(
      { error: "Terjadi kendala saat mengirim Fess. Silakan coba lagi." },
      { status: 500 }
    );
  }
}
