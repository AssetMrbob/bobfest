import { SupabaseClient } from "@supabase/supabase-js";
import { downloadAndValidateSlideImage } from "@/lib/storage/media-resolver";
import { sanitizeImageForThreads, SlideMediaRecord } from "@/lib/threads/threads-media";

export interface PreparedModerationImage {
  slideOrder: number;
  mimeType: "image/jpeg";
  base64Data: string;
}

export interface LocalImageScreeningResult {
  allValid: boolean;
  hasMedia: boolean;
  externalModerationAllowed: boolean;
  preparedImages: PreparedModerationImage[];
  errorSlide?: number;
  errorReason?: string;
}

/**
 * External image moderation via Gemini Free Tier remains disabled by default
 * until provider data-use terms, privacy disclosures, and user authorization
 * are explicitly established.
 */
export function isExternalImageModerationEnabled(): boolean {
  return process.env.ENABLE_GEMINI_IMAGE_MODERATION === "true";
}

/**
 * Locally validates, decodes, and strips EXIF/GPS/device metadata from all
 * slide image attachments before any permitted external processing.
 * Fails closed on missing, unreadable, or corrupted images.
 */
export async function screenSlideImagesLocally(
  adminClient: SupabaseClient,
  params: {
    submissionId: string;
    slides: Array<{ id: string; slide_order: number }>;
    mediaAssets: SlideMediaRecord[];
  }
): Promise<LocalImageScreeningResult> {
  const activeMedia = params.mediaAssets.filter((m) => m.status !== "deleted");
  if (activeMedia.length === 0) {
    return {
      allValid: true,
      hasMedia: false,
      externalModerationAllowed: isExternalImageModerationEnabled(),
      preparedImages: [],
    };
  }

  const externalAllowed = isExternalImageModerationEnabled();
  const preparedImages: PreparedModerationImage[] = [];

  for (const slide of params.slides) {
    const match =
      activeMedia.find((m) => m.slide_id === slide.id) ||
      (slide.slide_order === 1 && params.slides.length === 1 && activeMedia.length === 1 && !activeMedia[0].slide_id
        ? activeMedia[0]
        : undefined);

    if (!match) continue;

    if (!match.mime_type.startsWith("image/")) {
      return {
        allValid: false,
        hasMedia: true,
        externalModerationAllowed: externalAllowed,
        preparedImages: [],
        errorSlide: slide.slide_order,
        errorReason: "Lampirannya bukan foto.",
      };
    }

    const validation = await downloadAndValidateSlideImage(adminClient, {
      storagePath: match.storage_path,
      mimeType: match.mime_type,
      expectedSubmissionId: params.submissionId,
      assetSubmissionId: match.submission_id,
    });

    if (!validation.success || !validation.buffer) {
      console.warn("[Moderation] Image validation failed:", validation.error);
      return {
        allValid: false,
        hasMedia: true,
        externalModerationAllowed: externalAllowed,
        preparedImages: [],
        errorSlide: slide.slide_order,
        errorReason: "Fotonya tidak bisa dibuka oleh sistem.",
      };
    }

    try {
      const sanitized = await sanitizeImageForThreads(validation.buffer);
      preparedImages.push({
        slideOrder: slide.slide_order,
        mimeType: "image/jpeg",
        base64Data: sanitized.buffer.toString("base64"),
      });
    } catch (err) {
      console.warn("[Moderation] Image sanitizing failed:", err);
      return {
        allValid: false,
        hasMedia: true,
        externalModerationAllowed: externalAllowed,
        preparedImages: [],
        errorSlide: slide.slide_order,
        errorReason: "Fotonya gagal diproses oleh sistem.",
      };
    }
  }

  return {
    allValid: true,
    hasMedia: preparedImages.length > 0,
    externalModerationAllowed: externalAllowed,
    preparedImages,
  };
}
