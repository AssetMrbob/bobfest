import { SupabaseClient } from "@supabase/supabase-js";
import sharp from "sharp";
import { IMAGE_BUCKET, VIDEO_BUCKET } from "./storage-manager";

export const PERMITTED_MEDIA_BUCKETS = [
  IMAGE_BUCKET,
  "bobfess-media",
  "bobfess-attachments",
  VIDEO_BUCKET,
] as const;

const PERMITTED_BUCKET_SET = new Set<string>(PERMITTED_MEDIA_BUCKETS);
const SUPPORTED_IMAGE_FORMATS = new Set(["jpeg", "png", "webp"]);

export interface ResolvedMediaLocation {
  bucket: string;
  objectPath: string;
}

/**
 * Resolves a stored media path into its authoritative private Supabase Storage bucket
 * and bucket-relative object path. Safely strips bucket prefixes (including accidental
 * duplicates), rejects path traversal, and restricts to permitted media buckets.
 */
export function resolveStorageLocation(
  rawStoragePath: string,
  mimeType?: string
): ResolvedMediaLocation {
  if (!rawStoragePath || typeof rawStoragePath !== "string") {
    throw new Error("Invalid media storage path.");
  }

  const trimmed = rawStoragePath.trim();
  if (
    trimmed.length === 0 ||
    trimmed.includes("..") ||
    trimmed.startsWith("/") ||
    trimmed.includes("\\")
  ) {
    throw new Error("Unsafe or malformed media storage path.");
  }

  const parts = trimmed.split("/").filter(Boolean);
  if (parts.length === 0) {
    throw new Error("Empty media storage path.");
  }

  let bucket: string | undefined;
  let remainingParts = parts;

  if (PERMITTED_BUCKET_SET.has(parts[0])) {
    bucket = parts[0];
    remainingParts = parts.slice(1);
    // Guard against duplicate bucket prefixes such as bobfess-images/bobfess-images/...
    while (remainingParts.length > 0 && remainingParts[0] === bucket) {
      remainingParts = remainingParts.slice(1);
    }
  } else {
    // Unprefixed relative path: infer bucket from mimeType or default to IMAGE_BUCKET
    bucket = mimeType?.startsWith("video/") ? VIDEO_BUCKET : IMAGE_BUCKET;
  }

  const objectPath = remainingParts.join("/");
  if (!objectPath || !PERMITTED_BUCKET_SET.has(bucket)) {
    throw new Error("Media path does not resolve to a permitted storage object.");
  }

  return { bucket, objectPath };
}

export interface ValidatedSlideImageResult {
  success: boolean;
  buffer?: Buffer;
  width?: number;
  height?: number;
  format?: string;
  resolvedLocation?: ResolvedMediaLocation;
  error?: string;
}

/**
 * Downloads a private submission image attachment from Supabase Storage using
 * server-side credentials, validates submission ownership, and verifies actual
 * decoded image integrity via Sharp.
 */
export async function downloadAndValidateSlideImage(
  adminClient: SupabaseClient,
  params: {
    storagePath: string;
    mimeType?: string;
    expectedSubmissionId?: string;
    assetSubmissionId?: string;
  }
): Promise<ValidatedSlideImageResult> {
  if (
    params.expectedSubmissionId &&
    params.assetSubmissionId &&
    params.expectedSubmissionId !== params.assetSubmissionId
  ) {
    return {
      success: false,
      error: "Media attachment ownership mismatch.",
    };
  }

  let resolved: ResolvedMediaLocation;
  try {
    resolved = resolveStorageLocation(params.storagePath, params.mimeType);
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Invalid media storage path.",
    };
  }

  const { data: blob, error: dlErr } = await adminClient.storage
    .from(resolved.bucket)
    .download(resolved.objectPath);

  if (dlErr || !blob) {
    return {
      success: false,
      resolvedLocation: resolved,
      error: `Failed to download image from ${resolved.bucket}/${resolved.objectPath}: ${
        dlErr?.message || "Empty response"
      }`,
    };
  }

  const buffer = Buffer.from(await blob.arrayBuffer());
  if (!buffer || buffer.length === 0) {
    return {
      success: false,
      resolvedLocation: resolved,
      error: "Downloaded image file is empty.",
    };
  }

  try {
    const metadata = await sharp(buffer).metadata();
    if (
      !metadata.width ||
      !metadata.height ||
      metadata.width <= 0 ||
      metadata.height <= 0 ||
      !metadata.format ||
      !SUPPORTED_IMAGE_FORMATS.has(metadata.format)
    ) {
      return {
        success: false,
        resolvedLocation: resolved,
        error: `Unsupported or invalid image format (${metadata.format || "unknown"}).`,
      };
    }

    // Force full decode verification so truncated/corrupted image data fails closed
    await sharp(buffer).raw().toBuffer();

    return {
      success: true,
      buffer,
      width: metadata.width,
      height: metadata.height,
      format: metadata.format,
      resolvedLocation: resolved,
    };
  } catch (decodeErr) {
    return {
      success: false,
      resolvedLocation: resolved,
      error: `Corrupted or unreadable image file: ${
        decodeErr instanceof Error ? decodeErr.message : "decode failed"
      }`,
    };
  }
}
