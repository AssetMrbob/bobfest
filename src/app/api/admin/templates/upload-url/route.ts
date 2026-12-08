import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

const MAX_TEMPLATE_ASSET_BYTES = 10 * 1024 * 1024; // 10 MB

const ASSET_CONFIG: Record<
  "background" | "overlay" | "font",
  {
    folder: string;
    allowedExtensions: string[];
    allowedMimeTypes: string[];
  }
> = {
  background: {
    folder: "backgrounds",
    allowedExtensions: [".png", ".jpg", ".jpeg"],
    allowedMimeTypes: ["image/png", "image/jpeg", "image/jpg"],
  },
  overlay: {
    folder: "overlays",
    allowedExtensions: [".png"],
    allowedMimeTypes: ["image/png"],
  },
  font: {
    folder: "fonts",
    allowedExtensions: [".ttf", ".otf"],
    allowedMimeTypes: [
      "font/ttf",
      "font/otf",
      "application/font-sfnt",
      "application/x-font-ttf",
      "application/x-font-opentype",
      "application/octet-stream",
      "",
    ],
  },
};

export async function POST(request: NextRequest) {
  try {
    // 1. Admin Authentication & Role Verification
    const supabaseUser = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabaseUser.auth.getUser();

    if (!user) {
      return NextResponse.json(
        { error: "Sesi admin tidak valid. Silakan login kembali." },
        { status: 401 }
      );
    }

    const adminClient = createAdminSupabaseClient();
    const { data: profile } = await adminClient
      .from("admin_profiles")
      .select("role")
      .eq("user_id", user.id)
      .maybeSingle();

    if (profile?.role !== "admin") {
      return NextResponse.json(
        { error: "Akses ditolak. Memerlukan hak admin." },
        { status: 403 }
      );
    }

    // 2. Parse & Validate Payload
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Payload tidak valid." }, { status: 400 });
    }

    const { assetType, fileName, mimeType, sizeBytes } = body as {
      assetType?: string;
      fileName?: string;
      mimeType?: string;
      sizeBytes?: number;
    };

    if (assetType !== "background" && assetType !== "overlay" && assetType !== "font") {
      return NextResponse.json({ error: "Tipe aset tidak valid." }, { status: 400 });
    }

    if (typeof sizeBytes !== "number" || sizeBytes <= 0) {
      return NextResponse.json({ error: "File tidak valid atau kosong." }, { status: 400 });
    }

    if (sizeBytes > MAX_TEMPLATE_ASSET_BYTES) {
      return NextResponse.json(
        { error: "Ukuran file maksimal 10 MB." },
        { status: 413 }
      );
    }

    const config = ASSET_CONFIG[assetType];
    const cleanName = typeof fileName === "string" ? fileName.trim() : "";
    const lowerName = cleanName.toLowerCase();
    const hasValidExt = config.allowedExtensions.some((ext) => lowerName.endsWith(ext));
    const normalizedMime = typeof mimeType === "string" ? mimeType.toLowerCase().trim() : "";
    const hasValidMime = config.allowedMimeTypes.includes(normalizedMime);

    if (!hasValidExt || !hasValidMime) {
      return NextResponse.json(
        {
          error:
            assetType === "background"
              ? "Format background harus PNG atau JPG."
              : assetType === "overlay"
              ? "Format overlay harus PNG transparan."
              : "Format font harus TTF atau OTF.",
        },
        { status: 400 }
      );
    }

    // 3. Enforce Storage Quota Ceiling (95%)
    const { data: ledger } = await adminClient
      .from("storage_capacity_ledger")
      .select("total_budget_bytes, reconciled_stored_bytes, active_reserved_bytes")
      .eq("id", "global_storage")
      .maybeSingle();

    if (ledger) {
      const budget = ledger.total_budget_bytes || 1_000_000_000;
      const used = (ledger.reconciled_stored_bytes || 0) + (ledger.active_reserved_bytes || 0);
      if (used + sizeBytes > budget * 0.95) {
        return NextResponse.json(
          { error: "Kapasitas penyimpanan penuh (95%). Hapus aset lama terlebih dahulu." },
          { status: 507 }
        );
      }
    }

    // 4. Generate Unguessable Path & Signed Upload URL (private bucket: bobfess-templates)
    const safeName = cleanName.replace(/[^a-zA-Z0-9.-]/g, "_").slice(-80) || `asset${config.allowedExtensions[0]}`;
    const randomHex = randomBytes(8).toString("hex");
    const storagePath = `${config.folder}/${Date.now()}_${randomHex}_${safeName}`;

    const { data: uploadSign, error: signError } = await adminClient.storage
      .from("bobfess-templates")
      .createSignedUploadUrl(storagePath, { upsert: false });

    if (signError || !uploadSign) {
      console.error("[TemplateUploadUrl] Signed URL generation failed:", signError);
      return NextResponse.json(
        { error: "Gagal mengunggah file. Coba lagi." },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      signedUrl: uploadSign.signedUrl,
      token: uploadSign.token,
      path: storagePath,
      maxBytes: MAX_TEMPLATE_ASSET_BYTES,
    });
  } catch (err) {
    console.error("[TemplateUploadUrl] Unexpected error:", err);
    return NextResponse.json(
      { error: "Gagal mengunggah file. Coba lagi." },
      { status: 500 }
    );
  }
}
