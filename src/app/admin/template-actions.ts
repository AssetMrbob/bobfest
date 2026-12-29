"use server";

import { assertAdminSession } from "@/lib/security/admin-auth";
import { revalidatePath } from "next/cache";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { CustomTemplate } from "@/lib/types/template";
import { Json } from "@/lib/supabase/types";
import {
  renderFeedSlideJpeg,
  renderCompanionStoryJpeg,
} from "@/lib/rendering/template-renderer";
import { generateAndPersistPublicationAssets } from "@/lib/rendering/publication-asset-generator";

const MAX_TEMPLATE_ASSET_BYTES = 10 * 1024 * 1024; // 10 MB

const EXPECTED_FOLDER_BY_TYPE: Record<"background" | "overlay" | "font", string> = {
  background: "backgrounds/",
  overlay: "overlays/",
  font: "fonts/",
};

function isValidTemplateStoragePath(
  storagePath: string,
  assetType?: "background" | "overlay" | "font"
): boolean {
  if (!storagePath || typeof storagePath !== "string" || storagePath.includes("..")) {
    return false;
  }
  if (assetType) {
    return storagePath.startsWith(EXPECTED_FOLDER_BY_TYPE[assetType]);
  }
  return Object.values(EXPECTED_FOLDER_BY_TYPE).some((prefix) => storagePath.startsWith(prefix));
}

/**
 * Verifies a direct-to-storage uploaded template asset in `bobfess-templates`.
 * Validates ownership, file existence, and <= 10 MB size ceiling server-side.
 */
export async function verifyAndFinalizeTemplateAsset(params: {
  storagePath: string;
  assetType: "background" | "overlay" | "font";
}): Promise<{
  success: boolean;
  storagePath?: string;
  sizeBytes?: number;
  signedPreviewUrl?: string;
  error?: string;
}> {
  await assertAdminSession();
  const supabaseUser = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabaseUser.auth.getUser();
  if (!user) return { success: false, error: "Sesi kamu habis. Silakan masuk lagi." };

  const adminClient = createAdminSupabaseClient();
  const { data: profile } = await adminClient
    .from("admin_profiles")
    .select("role")
    .eq("user_id", user.id)
    .maybeSingle();

  if (profile?.role !== "admin") {
    return { success: false, error: "Akun ini bukan akun admin." };
  }

  const { storagePath, assetType } = params;
  if (!isValidTemplateStoragePath(storagePath, assetType)) {
    return { success: false, error: "File tidak dikenali. Unggah ulang." };
  }

  const folder = storagePath.split("/").slice(0, -1).join("/");
  const fileName = storagePath.split("/").pop();

  const { data: objects, error: listErr } = await adminClient.storage
    .from("bobfess-templates")
    .list(folder, { search: fileName });

  const targetFile = objects?.find((o) => o.name === fileName) || objects?.[0];
  const actualBytes = targetFile?.metadata?.size as number | undefined;

  if (listErr || !targetFile || !actualBytes || actualBytes <= 0) {
    return { success: false, error: "File tidak ditemukan di penyimpanan." };
  }

  if (actualBytes > MAX_TEMPLATE_ASSET_BYTES) {
    await adminClient.storage.from("bobfess-templates").remove([storagePath]);
    return { success: false, error: "Ukuran file maksimal 10 MB." };
  }

  let signedPreviewUrl: string | undefined;
  if (assetType === "background" || assetType === "overlay") {
    const { data: signed } = await adminClient.storage
      .from("bobfess-templates")
      .createSignedUrl(storagePath, 3600);
    signedPreviewUrl = signed?.signedUrl;
  }

  return {
    success: true,
    storagePath,
    sizeBytes: actualBytes,
    signedPreviewUrl,
  };
}

/**
 * Safely deletes an abandoned, replaced, or removed template asset from `bobfess-templates`.
 */
export async function deleteTemplateAsset(storagePath: string): Promise<{
  success: boolean;
  error?: string;
}> {
  await assertAdminSession();
  if (!isValidTemplateStoragePath(storagePath)) {
    return { success: false, error: "File tidak dikenali. Unggah ulang." };
  }

  const adminClient = createAdminSupabaseClient();
  const { error } = await adminClient.storage
    .from("bobfess-templates")
    .remove([storagePath]);

  if (error) {
    return { success: false, error: error.message };
  }
  return { success: true };
}

/**
 * Generates short-lived signed preview URLs for existing template assets.
 */
export async function getTemplateAssetPreviewUrls(params: {
  backgroundPath?: string | null;
  overlayPath?: string | null;
}): Promise<{
  backgroundUrl: string | null;
  overlayUrl: string | null;
}> {
  await assertAdminSession();
  const adminClient = createAdminSupabaseClient();

  let backgroundUrl: string | null = null;
  let overlayUrl: string | null = null;

  if (params.backgroundPath && isValidTemplateStoragePath(params.backgroundPath, "background")) {
    const { data } = await adminClient.storage
      .from("bobfess-templates")
      .createSignedUrl(params.backgroundPath, 3600);
    backgroundUrl = data?.signedUrl || null;
  }

  if (params.overlayPath && isValidTemplateStoragePath(params.overlayPath, "overlay")) {
    const { data } = await adminClient.storage
      .from("bobfess-templates")
      .createSignedUrl(params.overlayPath, 3600);
    overlayUrl = data?.signedUrl || null;
  }

  return { backgroundUrl, overlayUrl };
}

/**
 * Saves or updates a template configuration.
 */
export async function saveCustomTemplate(template: CustomTemplate): Promise<{
  success: boolean;
  templateId?: string;
  template?: CustomTemplate;
  conflict?: boolean;
  error?: string;
}> {
  await assertAdminSession();
  const supabaseUser = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabaseUser.auth.getUser();
  if (!user) return { success: false, error: "Sesi kamu habis. Silakan masuk lagi." };

  const adminClient = createAdminSupabaseClient();

  const isDefaultId = !template.id || template.id.includes("default");

  if (!isDefaultId) {
    const { data: existing, error: fetchErr } = await adminClient
      .from("templates")
      .select("id, version, is_active, category")
      .eq("id", template.id)
      .maybeSingle();

    if (fetchErr) {
      return { success: false, error: fetchErr.message };
    }

    if (existing && existing.version !== template.version) {
      return {
        success: false,
        conflict: true,
        error: "Template sudah diperbarui di sesi lain. Muat ulang halaman sebelum menyimpan.",
      };
    }

    if (existing?.is_active && template.is_active === false) {
      const { count } = await adminClient
        .from("templates")
        .select("id", { count: "exact", head: true })
        .eq("category", template.category)
        .eq("is_active", true)
        .neq("id", template.id);

      if (!count || count === 0) {
        return {
          success: false,
          error: "Harus ada minimal satu template aktif untuk kategori ini.",
        };
      }
    }
  }

  const persistedLayoutConfig = {
    ...template.layout_config,
    overlay_storage_path: template.overlay_storage_path ?? null,
  };

  const nextVersion = isDefaultId ? 1 : (template.version || 1) + 1;
  const payload = {
    name: template.name,
    category: template.category,
    dimensions: template.dimensions as unknown as Json,
    background_storage_path: template.background_storage_path,
    font_family: template.font_family,
    font_file_path: template.font_file_path,
    font_size_min: template.font_size_min,
    font_size_max: template.font_size_max,
    text_color: template.text_color,
    line_height: template.line_height,
    letter_spacing: template.letter_spacing,
    vertical_align: template.vertical_align,
    layout_config: persistedLayoutConfig as unknown as Json,
    is_active: template.is_active,
    version: nextVersion,
    updated_at: new Date().toISOString(),
  };

  const { data, error } = isDefaultId
    ? await adminClient.from("templates").insert(payload).select().single()
    : await adminClient
        .from("templates")
        .upsert({ id: template.id, ...payload }, { onConflict: "id" })
        .select()
        .single();

  if (error || !data) {
    return { success: false, error: error?.message || "Failed to persist template." };
  }

  // Only deactivate other templates in the same category AFTER saving succeeds
  if (data.is_active) {
    await adminClient
      .from("templates")
      .update({ is_active: false })
      .eq("category", data.category)
      .neq("id", data.id);
  }

  // Create immutable template version snapshot
  await adminClient.from("template_versions").insert({
    template_id: data.id,
    version: data.version,
    snapshot: data,
  });

  const savedRaw = data as unknown as CustomTemplate;
  const layoutObj = savedRaw.layout_config as unknown as { overlay_storage_path?: string | null };
  const mappedSaved: CustomTemplate = {
    ...savedRaw,
    overlay_storage_path: savedRaw.overlay_storage_path ?? layoutObj?.overlay_storage_path ?? null,
  };

  revalidatePath("/admin/templates");
  return { success: true, templateId: data.id, template: mappedSaved };
}

/**
 * Fetches all templates from database, prioritizing active templates first.
 */
export async function getCustomTemplates(): Promise<{
  templates: CustomTemplate[];
  error?: string;
}> {
  await assertAdminSession();
  const adminClient = createAdminSupabaseClient();
  const { data, error } = await adminClient
    .from("templates")
    .select("*")
    .order("is_active", { ascending: false })
    .order("updated_at", { ascending: false });

  if (error) {
    return { templates: [], error: error.message };
  }

  const mappedTemplates = ((data as unknown as CustomTemplate[]) || []).map((tpl) => {
    const layoutObj = tpl.layout_config as unknown as { overlay_storage_path?: string | null };
    return {
      ...tpl,
      overlay_storage_path: tpl.overlay_storage_path ?? layoutObj?.overlay_storage_path ?? null,
    };
  });

  return { templates: mappedTemplates };
}

export interface RenderPreviewRequest {
  template: CustomTemplate;
  message: string;
  recipient?: string;
  publicCode?: string;
  slideOrder?: 1 | 2;
  renderStory?: boolean;
  sampleMediaUrl?: string;
  sampleTimestamp?: string;
}

export interface RenderPreviewResponse {
  success: boolean;
  feedJpegBase64?: string;
  storyJpegBase64?: string;
  fits: boolean;
  overflowReason?: string;
  error?: string;
}

/**
 * Authoritative Unified Server-Side Preview Renderer.
 * Uses the exact same production Sharp pipeline to generate base64 JPEG previews for the admin studio.
 */
export async function renderUnifiedPreview(
  params: RenderPreviewRequest
): Promise<RenderPreviewResponse> {
  await assertAdminSession();

  try {
    const { template, message, recipient, publicCode, slideOrder, renderStory, sampleMediaUrl } = params;

    let photoBuffer: Buffer | undefined;
    if (sampleMediaUrl) {
      try {
        const res = await fetch(sampleMediaUrl);
        if (res.ok) {
          const ab = await res.arrayBuffer();
          photoBuffer = Buffer.from(ab);
        }
      } catch {
        // Fall back to no photo
      }
    }

    const resolvedPreviewTimestamp = params.sampleTimestamp || new Date().toISOString();

    // When previewing a Story template, render the actual Feed asset using the active Feed template
    // rather than rendering the Story template's own layers onto the embedded Feed slide.
    let feedTemplateForRender = template;
    if (template.category === "story") {
      const adminClient = createAdminSupabaseClient();
      const targetFeedCategory = photoBuffer ? "photo_feed" : "text_feed";
      const { data: activeFeed } = await adminClient
        .from("templates")
        .select("*")
        .eq("is_active", true)
        .eq("category", targetFeedCategory)
        .maybeSingle();

      if (activeFeed) {
        const mapped = activeFeed as unknown as CustomTemplate;
        const layoutObj = mapped.layout_config as unknown as { overlay_storage_path?: string | null };
        feedTemplateForRender = {
          ...mapped,
          overlay_storage_path: mapped.overlay_storage_path ?? layoutObj?.overlay_storage_path ?? null,
        };
      }
    }

    const feedResult = await renderFeedSlideJpeg({
      message,
      recipient: feedTemplateForRender.layout_config.show_recipient !== false ? recipient : undefined,
      publicCode: feedTemplateForRender.layout_config.show_code !== false ? publicCode : undefined,
      slideOrder: feedTemplateForRender.layout_config.show_slide_number !== false ? slideOrder : undefined,
      template: feedTemplateForRender,
      photoBuffer,
      publicationTimestamp: resolvedPreviewTimestamp,
    });

    let storyJpegBase64: string | undefined;
    if (renderStory || template.category === "story") {
      const storyBuf = await renderCompanionStoryJpeg(
        feedResult.buffer,
        template,
        undefined,
        undefined,
        resolvedPreviewTimestamp,
        { message, recipient, publicCode, slideOrder }
      );
      storyJpegBase64 = `data:image/jpeg;base64,${storyBuf.toString("base64")}`;
    }

    const isMessageHidden = template.layout_config.message_box?.visible === false;

    return {
      success: true,
      feedJpegBase64: `data:image/jpeg;base64,${feedResult.buffer.toString("base64")}`,
      storyJpegBase64,
      fits: isMessageHidden ? true : feedResult.fits,
      overflowReason: isMessageHidden ? undefined : feedResult.overflowReason,
    };
  } catch (err) {
    return {
      success: false,
      fits: false,
      error: (err as Error).message || "Rendering failed.",
    };
  }
}

/**
 * Generates and stores Instagram Feed and Story assets for a publication batch.
 * Guarantees zero text overflow, holding batch for review if validation fails.
 */
export async function generatePublicationAssets(
  submissionId: string,
  templateId?: string,
  batchId?: string
): Promise<{
  success: boolean;
  feedAssetUrls?: string[];
  storyAssetUrl?: string;
  validationError?: string;
  error?: string;
}> {
  await assertAdminSession();
  const supabaseUser = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabaseUser.auth.getUser();
  if (!user) return { success: false, error: "Sesi kamu habis. Silakan masuk lagi." };

  const res = await generateAndPersistPublicationAssets({
    submissionId,
    templateId,
    batchId,
  });

  if (!res.success) {
    return {
      success: false,
      validationError: res.validationError,
      error: res.error,
    };
  }

  // Generate signed preview URLs for admin UI
  const adminClient = createAdminSupabaseClient();
  const feedUrls: string[] = [];
  if (res.feedAssetPaths) {
    for (const p of res.feedAssetPaths) {
      const { data } = await adminClient.storage.from("bobfess-published").createSignedUrl(p, 3600);
      if (data?.signedUrl) feedUrls.push(data.signedUrl);
    }
  }

  let storySignedUrl: string | undefined;
  if (res.storyAssetPath) {
    const { data } = await adminClient.storage.from("bobfess-published").createSignedUrl(res.storyAssetPath, 3600);
    storySignedUrl = data?.signedUrl;
  }

  return {
    success: true,
    feedAssetUrls: feedUrls,
    storyAssetUrl: storySignedUrl,
  };
}
