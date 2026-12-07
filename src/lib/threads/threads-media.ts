import sharp from "sharp";
import { SupabaseClient } from "@supabase/supabase-js";
import { downloadAndValidateSlideImage } from "@/lib/storage/media-resolver";
import { PUBLISHED_BUCKET } from "@/lib/storage/storage-manager";

export interface SlideMediaRecord {
  id: string;
  submission_id: string;
  slide_id?: string | null;
  storage_path: string;
  mime_type: string;
  status: string;
}

export interface PreparedThreadsSlideMedia {
  slideOrder: 1 | 2;
  hasPhoto: boolean;
  sanitizedBuffer?: Buffer;
  width?: number;
  height?: number;
  format?: string;
  tempStoragePath?: string;
  signedUrl?: string;
}

/**
 * Resolves the strict slide-associated image attachment for a submission slide.
 * Never copies Slide 1's attachment to Slide 2.
 */
export function resolveStrictSlideImageAsset(params: {
  slideId: string;
  slideOrder: number;
  totalSlides: number;
  hasExplicitSlides: boolean;
  mediaAssets: SlideMediaRecord[];
}): SlideMediaRecord | undefined {
  const activeMedia = params.mediaAssets.filter((m) => m.status !== "deleted");
  const explicitMatch = params.hasExplicitSlides
    ? activeMedia.find((m) => m.slide_id === params.slideId)
    : undefined;

  const legacyUnassigned = activeMedia.filter((m) => !m.slide_id);
  const legacyFallback =
    !explicitMatch &&
    params.slideOrder === 1 &&
    params.totalSlides === 1 &&
    legacyUnassigned.length === 1
      ? legacyUnassigned[0]
      : undefined;

  const candidate = explicitMatch || legacyFallback;
  if (!candidate || !candidate.mime_type.startsWith("image/")) {
    return undefined;
  }
  return candidate;
}

/**
 * Strips EXIF, GPS, device, and sensitive metadata while normalizing orientation
 * and preserving the original visual content and aspect ratio.
 * Converts to clean JPEG for universal Threads IMAGE API compatibility.
 */
export async function sanitizeImageForThreads(rawBuffer: Buffer): Promise<{
  buffer: Buffer;
  width: number;
  height: number;
  format: "jpeg";
}> {
  const { data, info } = await sharp(rawBuffer)
    .rotate()
    .jpeg({ quality: 92, mozjpeg: true })
    .toBuffer({ resolveWithObject: true });

  if (!info.width || !info.height || info.width <= 0 || info.height <= 0) {
    throw new Error("Sanitized Threads image has invalid dimensions.");
  }

  return {
    buffer: data,
    width: info.width,
    height: info.height,
    format: "jpeg",
  };
}

/**
 * Downloads, validates, strips metadata, and optionally stages a temporary
 * signed derivative in private storage for Meta Threads server ingestion.
 * Never logs signed URLs or credentials.
 */
export async function prepareThreadsSlideMedia(
  adminClient: SupabaseClient,
  params: {
    submissionId: string;
    publicCode: string;
    slideId: string;
    slideOrder: 1 | 2;
    totalSlides: number;
    hasExplicitSlides: boolean;
    mediaAssets: SlideMediaRecord[];
    dryRun?: boolean;
  }
): Promise<{ success: boolean; media?: PreparedThreadsSlideMedia; error?: string }> {
  const slideMedia = resolveStrictSlideImageAsset({
    slideId: params.slideId,
    slideOrder: params.slideOrder,
    totalSlides: params.totalSlides,
    hasExplicitSlides: params.hasExplicitSlides,
    mediaAssets: params.mediaAssets,
  });

  if (!slideMedia) {
    return {
      success: true,
      media: {
        slideOrder: params.slideOrder,
        hasPhoto: false,
      },
    };
  }

  const validation = await downloadAndValidateSlideImage(adminClient, {
    storagePath: slideMedia.storage_path,
    mimeType: slideMedia.mime_type,
    expectedSubmissionId: params.submissionId,
    assetSubmissionId: slideMedia.submission_id,
  });

  if (!validation.success || !validation.buffer) {
    return {
      success: false,
      error: `Threads Slide ${params.slideOrder} photo failed validation (${
        validation.error || "unreadable media"
      }).`,
    };
  }

  let sanitized: Awaited<ReturnType<typeof sanitizeImageForThreads>>;
  try {
    sanitized = await sanitizeImageForThreads(validation.buffer);
  } catch (err) {
    return {
      success: false,
      error: `Threads Slide ${params.slideOrder} photo sanitization failed: ${
        err instanceof Error ? err.message : "unknown error"
      }`,
    };
  }

  if (params.dryRun) {
    return {
      success: true,
      media: {
        slideOrder: params.slideOrder,
        hasPhoto: true,
        sanitizedBuffer: sanitized.buffer,
        width: sanitized.width,
        height: sanitized.height,
        format: sanitized.format,
      },
    };
  }

  const tempStoragePath = `threads-temp/${params.publicCode}_slide_${params.slideOrder}_${Date.now()}.jpg`;
  const { error: uploadErr } = await adminClient.storage
    .from(PUBLISHED_BUCKET)
    .upload(tempStoragePath, sanitized.buffer, {
      contentType: "image/jpeg",
      upsert: false,
    });

  if (uploadErr) {
    return {
      success: false,
      error: `Failed to stage temporary Threads media for Slide ${params.slideOrder}: ${uploadErr.message}`,
    };
  }

  const { data: signedData, error: signedErr } = await adminClient.storage
    .from(PUBLISHED_BUCKET)
    .createSignedUrl(tempStoragePath, 3600);

  if (signedErr || !signedData?.signedUrl) {
    return {
      success: false,
      error: `Failed to generate temporary signed URL for Threads Slide ${params.slideOrder}.`,
    };
  }

  return {
    success: true,
    media: {
      slideOrder: params.slideOrder,
      hasPhoto: true,
      sanitizedBuffer: sanitized.buffer,
      width: sanitized.width,
      height: sanitized.height,
      format: sanitized.format,
      tempStoragePath,
      signedUrl: signedData.signedUrl,
    },
  };
}
