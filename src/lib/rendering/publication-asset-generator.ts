import "server-only";

import { createHash } from "crypto";
import sharp from "sharp";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { downloadAndValidateSlideImage } from "@/lib/storage/media-resolver";
import { CustomTemplate } from "@/lib/types/template";
import { loadParsedFont } from "./font-manager";
import { findUndrawableLetters } from "./text-shapes";
import {
  layoutTextWithGlyphMeasurement,
  renderFeedSlideJpeg,
  renderCompanionStoryJpeg,
} from "./template-renderer";

export interface SlideFontMeasurement {
  slideOrder: number;
  fontSize: number;
  fits: boolean;
  templateId: string;
  templateCategory: string;
}

export interface GeneratePublicationAssetsResult {
  success: boolean;
  feedAssetPaths?: string[];
  storyAssetPath?: string;
  feedBuffers?: Buffer[];
  storyBuffer?: Buffer;
  templateVersionId?: string;
  measuredFontSizes?: SlideFontMeasurement[];
  sharedFontSize?: number;
  validationError?: string;
  error?: string;
}

/**
 * Server-only service to generate and persist authoritative publication assets
 * for a submission / publication batch.
 *
 * Rules:
 * 1. Selects the correct active template for each slide according to its attachment type
 *    (photo_feed if slide has photo attachment, text_feed otherwise).
 * 2. Resolves media attachment from the correct private storage bucket ("bobfess-media", "bobfess-images").
 * 3. Enforces strict zero text overflow; holds publication for review if text does not fit.
 * 4. Verifies storage uploads before marking assets as ready.
 * 5. Returns persisted storage paths and pins the template version snapshot.
 */
export async function generateAndPersistPublicationAssets(params: {
  submissionId: string;
  templateId?: string;
  batchId?: string;
  publicationTimestamp?: Date | string;
  dryRun?: boolean;
  fitModeOverride?: "cover" | "contain";
}): Promise<GeneratePublicationAssetsResult> {
  const adminClient = createAdminSupabaseClient();
  const { submissionId, templateId, batchId } = params;

  // Resolve intended publication timestamp (batch scheduled_time, explicit override, or immediate initiation time)
  let resolvedTimestamp: Date | string = params.publicationTimestamp || new Date();
  if (!params.publicationTimestamp && batchId) {
    const { data: batchRow } = await adminClient
      .from("publication_batches")
      .select("scheduled_time")
      .eq("id", batchId)
      .maybeSingle();
    if (batchRow?.scheduled_time) {
      resolvedTimestamp = batchRow.scheduled_time;
    }
  }

  // 1. Fetch submission with slides and media assets
  const { data: sub, error: subErr } = await adminClient
    .from("submissions")
    .select("*, submission_slides(*), media_assets(*)")
    .eq("id", submissionId)
    .single();

  if (subErr || !sub) {
    return { success: false, error: `Submission not found: ${subErr?.message || "Invalid submission"}` };
  }

  // 2. Fetch all active templates to match by category per slide
  const { data: allActiveTemplates } = await adminClient
    .from("templates")
    .select("*")
    .eq("is_active", true);

  const activeTemplates = (allActiveTemplates as unknown as CustomTemplate[]) || [];
  const textTemplate =
    activeTemplates.find((t) => t.category === "text_feed") ||
    activeTemplates[0] ||
    getDefaultTemplate("text_feed");
  const photoTemplate =
    activeTemplates.find((t) => t.category === "photo_feed") ||
    textTemplate;
  const storyTemplate =
    activeTemplates.find((t) => t.category === "story") ||
    getDefaultTemplate("story");

  // If specific templateId requested, use it as override
  let overrideTemplate: CustomTemplate | undefined;
  if (templateId) {
    const { data: specified } = await adminClient
      .from("templates")
      .select("*")
      .eq("id", templateId)
      .maybeSingle();
    if (specified) {
      overrideTemplate = specified as unknown as CustomTemplate;
    }
  }

  // 3. Prepare slides ordered
  const hasExplicitSlides = Boolean(sub.submission_slides && sub.submission_slides.length > 0);
  const rawSlides = hasExplicitSlides
    ? [...sub.submission_slides].sort((a, b) => a.slide_order - b.slide_order)
    : [{ id: "legacy-slide-1", slide_order: 1, message: sub.message }];

  const slides = rawSlides.slice(0, 2); // Max 2 slides
  const mediaList = (sub.media_assets || []).filter((m) => m.status !== "deleted");

  const feedAssetPaths: string[] = [];
  const feedBuffers: Buffer[] = [];
  let slide1HadPhoto = false;
  let slide1PhotoComposited = false;
  let pinnedTemplateId: string | undefined;

  // 4. Pass 1: Resolve media, select template, and measure individual slide font sizes
  interface PreparedSlide {
    slide: (typeof slides)[number];
    hasPhoto: boolean;
    photoBuffer?: Buffer;
    chosenTemplate: CustomTemplate;
    measuredFontSize: number;
    fits: boolean;
    overflowReason?: string;
  }

  const preparedSlides: PreparedSlide[] = [];
  const measuredFontSizes: SlideFontMeasurement[] = [];

  for (const s of slides) {
    // Strict slide media resolution:
    // - Match explicitly by slide_id === s.id
    // - Only allow legacy fallback when media genuinely has no slide_id and assignment is unambiguous
    const explicitMatch = hasExplicitSlides
      ? mediaList.find((m) => m.slide_id === s.id)
      : undefined;
    const legacyUnassigned = mediaList.filter((m) => !m.slide_id);
    const legacyFallback =
      !explicitMatch &&
      s.slide_order === 1 &&
      slides.length === 1 &&
      legacyUnassigned.length === 1
        ? legacyUnassigned[0]
        : undefined;

    const slideMedia = explicitMatch || legacyFallback;
    const hasPhoto = !!slideMedia && slideMedia.mime_type.startsWith("image/");

    let photoBuffer: Buffer | undefined;
    if (hasPhoto && slideMedia?.storage_path) {
      const imgValidation = await downloadAndValidateSlideImage(adminClient, {
        storagePath: slideMedia.storage_path,
        mimeType: slideMedia.mime_type,
        expectedSubmissionId: sub.id,
        assetSubmissionId: slideMedia.submission_id,
      });

      if (!imgValidation.success || !imgValidation.buffer) {
        return {
          success: false,
          validationError: `Slide ${s.slide_order} photo failed validation (${imgValidation.error || "unreadable media"}). Publication held for admin review.`,
        };
      }
      photoBuffer = imgValidation.buffer;
    }

    // Select active template matching slide attachment category
    const chosenTemplate = overrideTemplate || (hasPhoto ? photoTemplate : textTemplate);
    pinnedTemplateId = chosenTemplate.id;

    if (hasPhoto) {
      const mBox = chosenTemplate.layout_config.media_box;
      if (!mBox || mBox.visible === false || mBox.width <= 0 || mBox.height <= 0) {
        return {
          success: false,
          validationError: `Slide ${s.slide_order} requires a visible media_box in Photo Feed template. Publication held for admin review.`,
        };
      }
    }

    const msgBox = chosenTemplate.layout_config.message_box;
    const isMessageVisible = msgBox && msgBox.visible !== false && Boolean(s.message && s.message.trim().length > 0);
    let measuredFontSize = chosenTemplate.font_size_max;
    let fits = true;
    let overflowReason: string | undefined;

    if (isMessageVisible) {
      const { font } = await loadParsedFont(chosenTemplate.font_file_path);
      const undrawable = findUndrawableLetters(font, s.message);
      if (undrawable.length > 0) {
        return {
          success: false,
          validationError: `Slide ${s.slide_order} memakai huruf yang belum bisa digambar (${undrawable.slice(0, 8).join(" ")}).`,
        };
      }
      const layout = layoutTextWithGlyphMeasurement(
        font,
        s.message,
        msgBox,
        chosenTemplate.font_size_min,
        chosenTemplate.font_size_max,
        chosenTemplate.line_height,
        chosenTemplate.letter_spacing
      );
      measuredFontSize = layout.fontSize;
      fits = layout.fits;
      overflowReason = layout.overflowReason;
    }

    measuredFontSizes.push({
      slideOrder: s.slide_order,
      fontSize: measuredFontSize,
      fits,
      templateId: chosenTemplate.id,
      templateCategory: chosenTemplate.category,
    });

    if (!fits) {
      return {
        success: false,
        measuredFontSizes,
        validationError: `Slide ${s.slide_order} overflow: ${overflowReason}. Publication held for admin review.`,
      };
    }

    preparedSlides.push({
      slide: s,
      hasPhoto,
      photoBuffer,
      chosenTemplate,
      measuredFontSize,
      fits,
      overflowReason,
    });
  }

  // Pass 2: Calculate shared font size for multi-slide carousels
  const isCarousel = preparedSlides.length > 1;
  const sharedFontSize = isCarousel
    ? Math.min(...preparedSlides.map((p) => p.measuredFontSize))
    : preparedSlides[0]?.measuredFontSize;

  if (isCarousel && sharedFontSize !== undefined) {
    for (const p of preparedSlides) {
      if (
        sharedFontSize < p.chosenTemplate.font_size_min ||
        sharedFontSize > p.chosenTemplate.font_size_max
      ) {
        return {
          success: false,
          measuredFontSizes,
          sharedFontSize,
          validationError: `Shared carousel font size (${sharedFontSize}px) violates Slide ${p.slide.slide_order} template limits (${p.chosenTemplate.font_size_min}px–${p.chosenTemplate.font_size_max}px). Publication held for admin review.`,
        };
      }
    }
  }

  // 4b. Render each slide using sharedFontSize (for carousels) or optimal auto-fit (for single slide)
  for (const p of preparedSlides) {
    const { slide: s, hasPhoto, photoBuffer, chosenTemplate } = p;

    const renderRes = await renderFeedSlideJpeg({
      message: s.message,
      recipient: chosenTemplate.layout_config.show_recipient !== false ? sub.recipient : undefined,
      publicCode: chosenTemplate.layout_config.show_code !== false ? sub.public_code : undefined,
      slideOrder:
        chosenTemplate.layout_config.show_slide_number !== false && slides.length > 1
          ? (s.slide_order as 1 | 2)
          : undefined,
      template: chosenTemplate,
      photoBuffer,
      publicationTimestamp: resolvedTimestamp,
      overrideFontSize: isCarousel ? sharedFontSize : undefined,
      fitModeOverride: params.fitModeOverride,
    });

    if (hasPhoto && !renderRes.photoComposited) {
      return {
        success: false,
        measuredFontSizes,
        sharedFontSize,
        validationError: `Slide ${s.slide_order} photo composition failed. Publication held for admin review.`,
      };
    }

    if (s.slide_order === 1) {
      slide1HadPhoto = hasPhoto;
      slide1PhotoComposited = renderRes.photoComposited;
    }

    if (!renderRes.fits) {
      return {
        success: false,
        measuredFontSizes,
        sharedFontSize,
        validationError: `Slide ${s.slide_order} overflow: ${renderRes.overflowReason}. Publication held for admin review.`,
      };
    }

    if (!params.dryRun) {
      const expectedSha256 = createHash("sha256").update(renderRes.buffer).digest("hex");

      // Upload to bobfess-published storage bucket
      const feedPath = `posts/${sub.public_code}_slide_${s.slide_order}_${Date.now()}.jpg`;
      const { error: uploadErr } = await adminClient.storage
        .from("bobfess-published")
        .upload(feedPath, renderRes.buffer, {
          contentType: "image/jpeg",
          upsert: false,
        });

      if (uploadErr) {
        return {
          success: false,
          error: `Failed to persist feed slide ${s.slide_order} to storage: ${uploadErr.message}`,
        };
      }

      // Download & verify persisted asset integrity (checksum + exact dimensions)
      const { data: verifyBlob, error: verifyDlErr } = await adminClient.storage
        .from("bobfess-published")
        .download(feedPath);

      if (verifyDlErr || !verifyBlob) {
        return {
          success: false,
          error: `Verification failed for uploaded slide asset ${feedPath}: ${verifyDlErr?.message || "missing"}`,
        };
      }

      const persistedBuf = Buffer.from(await verifyBlob.arrayBuffer());
      const persistedSha256 = createHash("sha256").update(persistedBuf).digest("hex");
      if (persistedSha256 !== expectedSha256) {
        return {
          success: false,
          error: `Checksum mismatch for persisted slide asset ${feedPath}.`,
        };
      }

      const persistedMeta = await sharp(persistedBuf).metadata();
      if (
        persistedMeta.width !== chosenTemplate.dimensions.width ||
        persistedMeta.height !== chosenTemplate.dimensions.height
      ) {
        return {
          success: false,
          error: `Dimension mismatch for persisted slide asset ${feedPath} (${persistedMeta.width}x${persistedMeta.height}).`,
        };
      }

      feedAssetPaths.push(feedPath);
    }
    feedBuffers.push(renderRes.buffer);
  }

  // 5. Render Companion Story from Slide 1 (never from an invalid or incomplete Feed asset)
  let storyAssetPath: string | undefined;
  let storyBuffer: Buffer | undefined;
  if (feedBuffers.length > 0) {
    if (slide1HadPhoto && !slide1PhotoComposited) {
      return {
        success: false,
        measuredFontSizes,
        sharedFontSize,
        validationError: "Companion Story cannot be generated from an incomplete Slide 1 Feed asset.",
      };
    }

    storyBuffer = await renderCompanionStoryJpeg(
      feedBuffers[0],
      storyTemplate,
      undefined,
      undefined,
      resolvedTimestamp,
      {
        message: slides[0]?.message,
        recipient: sub.recipient,
        publicCode: sub.public_code,
        slideOrder: slides.length > 1 ? 1 : undefined,
      }
    );

    if (!params.dryRun) {
      const storyExpectedSha = createHash("sha256").update(storyBuffer).digest("hex");
      const sPath = `stories/${sub.public_code}_story_${Date.now()}.jpg`;

      const { error: sUploadErr } = await adminClient.storage
        .from("bobfess-published")
        .upload(sPath, storyBuffer, {
          contentType: "image/jpeg",
          upsert: false,
        });

      if (sUploadErr) {
        return {
          success: false,
          error: `Failed to persist Companion Story to storage: ${sUploadErr.message}`,
        };
      }

      const { data: verifyStoryBlob, error: verifyStoryErr } = await adminClient.storage
        .from("bobfess-published")
        .download(sPath);

      if (verifyStoryErr || !verifyStoryBlob) {
        return {
          success: false,
          error: `Verification failed for uploaded Companion Story ${sPath}.`,
        };
      }

      const persistedStoryBuf = Buffer.from(await verifyStoryBlob.arrayBuffer());
      const storyPersistedSha = createHash("sha256").update(persistedStoryBuf).digest("hex");
      if (storyPersistedSha !== storyExpectedSha) {
        return {
          success: false,
          error: `Checksum mismatch for persisted Companion Story ${sPath}.`,
        };
      }

      const storyMeta = await sharp(persistedStoryBuf).metadata();
      if (storyMeta.width !== 1080 || storyMeta.height !== 1920) {
        return {
          success: false,
          error: `Companion Story dimension mismatch (${storyMeta.width}x${storyMeta.height}).`,
        };
      }

      storyAssetPath = sPath;
    }
  }

  // 6. Pin template version snapshot if template is in database
  let templateVersionId: string | undefined;
  if (pinnedTemplateId && !pinnedTemplateId.includes("default")) {
    const { data: latestVersion } = await adminClient
      .from("template_versions")
      .select("id")
      .eq("template_id", pinnedTemplateId)
      .order("version", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (latestVersion) {
      templateVersionId = latestVersion.id;
    }
  }

  // 7. If batchId provided (and not dryRun), persist directly to publication_batches
  if (batchId && !params.dryRun) {
    const { error: updateErr } = await adminClient
      .from("publication_batches")
      .update({
        feed_asset_paths: feedAssetPaths,
        story_asset_path: storyAssetPath || null,
        template_version_id: templateVersionId || null,
        rendered_at: new Date().toISOString(),
      })
      .eq("id", batchId);

    if (updateErr) {
      return {
        success: false,
        error: `Failed to update publication_batches with asset paths: ${updateErr.message}`,
      };
    }
  }

  return {
    success: true,
    feedAssetPaths,
    storyAssetPath,
    feedBuffers: params.dryRun ? feedBuffers : undefined,
    storyBuffer: params.dryRun ? storyBuffer : undefined,
    templateVersionId,
    measuredFontSizes,
    sharedFontSize,
  };
}

function getDefaultTemplate(category: "text_feed" | "photo_feed" | "story"): CustomTemplate {
  if (category === "photo_feed") {
    return {
      id: "default-photo-feed",
      name: "Split Photo & Text Feed",
      category: "photo_feed",
      dimensions: { width: 1080, height: 1350 },
      background_storage_path: null,
      font_family: "Geist",
      font_file_path: null,
      font_size_min: 22,
      font_size_max: 36,
      text_color: "#171717",
      line_height: 1.35,
      letter_spacing: 0,
      vertical_align: "top",
      layout_config: {
        media_box: { x: 100, y: 200, width: 880, height: 520, visible: true, locked: false, fitMode: "cover" },
        message_box: { x: 100, y: 760, width: 880, height: 420, visible: true, locked: false },
        recipient_box: { x: 100, y: 140, width: 480, height: 40, visible: true, locked: false },
        timestamp_box: {
          x: 600,
          y: 90,
          width: 380,
          height: 40,
          visible: true,
          locked: false,
          format: "DD MMM YYYY · HH:mm WIB",
          font_size: 22,
          font_weight: "500",
          text_color: "#525252",
          opacity: 0.75,
          align: "right",
        },
        code_box: { x: 100, y: 1220, width: 880, height: 40, visible: true, locked: false },
      },
      is_active: true,
      version: 1,
    };
  }

  if (category === "story") {
    return {
      id: "default-story",
      name: "Standard Companion Story",
      category: "story",
      dimensions: { width: 1080, height: 1920 },
      background_storage_path: null,
      font_family: "Geist",
      font_file_path: null,
      font_size_min: 24,
      font_size_max: 38,
      text_color: "#171717",
      line_height: 1.35,
      letter_spacing: 0,
      vertical_align: "top",
      layout_config: {
        story_feed_box: { x: 108, y: 400, width: 864, height: 1080, visible: true, locked: false, fitMode: "contain" },
        message_box: { x: 100, y: 1520, width: 880, height: 240, visible: false, locked: false },
        recipient_box: { x: 100, y: 140, width: 480, height: 40, visible: false, locked: false },
        timestamp_box: {
          x: 600,
          y: 120,
          width: 380,
          height: 44,
          visible: false,
          locked: false,
          format: "DD MMM YYYY · HH:mm WIB",
          font_size: 24,
          font_weight: "500",
          text_color: "#525252",
          opacity: 0.75,
          align: "right",
        },
        code_box: { x: 100, y: 1800, width: 880, height: 40, visible: false, locked: false },
        show_recipient: false,
        show_code: false,
        show_slide_number: false,
        show_timestamp: false,
      },
      is_active: true,
      version: 1,
    };
  }

  return {
    id: "default-text-feed",
    name: "Classic Swiss Text Feed",
    category: "text_feed",
    dimensions: { width: 1080, height: 1350 },
    background_storage_path: null,
    font_family: "Geist",
    font_file_path: null,
    font_size_min: 24,
    font_size_max: 44,
    text_color: "#171717",
    line_height: 1.35,
    letter_spacing: 0,
    vertical_align: "top",
    layout_config: {
      message_box: { x: 100, y: 280, width: 880, height: 750, visible: true, locked: false },
      recipient_box: { x: 100, y: 200, width: 480, height: 50, visible: true, locked: false },
      timestamp_box: {
        x: 600,
        y: 90,
        width: 380,
        height: 40,
        visible: true,
        locked: false,
        format: "DD MMM YYYY · HH:mm WIB",
        font_size: 22,
        font_weight: "500",
        text_color: "#525252",
        opacity: 0.75,
        align: "right",
      },
      code_box: { x: 100, y: 1200, width: 880, height: 40, visible: true, locked: false },
    },
    is_active: true,
    version: 1,
  };
}
