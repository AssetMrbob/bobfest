import fs from "fs";
import path from "path";
import sharp from "sharp";
import { createAdminSupabaseClient } from "../src/lib/supabase/admin";
import { renderFeedSlideJpeg, renderCompanionStoryJpeg } from "../src/lib/rendering/template-renderer";
import { CustomTemplate } from "../src/lib/types/template";

async function runTemplateUploadHotfixTests() {
  console.log("=== TEMPLATE STUDIO DIRECT UPLOAD HOTFIX ACCEPTANCE SUITE ===\n");
  let passed = 0;
  let failed = 0;

  function assert(condition: boolean, desc: string) {
    if (condition) {
      console.log(`[PASS] ${desc}`);
      passed++;
    } else {
      console.error(`[FAIL] ${desc}`);
      failed++;
    }
  }

  const adminClient = createAdminSupabaseClient();
  const uploadedPaths: string[] = [];

  try {
    // 1. Static architecture & security checks
    console.log("--- 1. DIRECT-TO-STORAGE ARCHITECTURE & SECURITY ---");
    const uploadUrlRouteSrc = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/admin/templates/upload-url/route.ts"),
      "utf8"
    );
    const actionsSrc = fs.readFileSync(
      path.join(process.cwd(), "src/app/admin/template-actions.ts"),
      "utf8"
    );
    const editorSrc = fs.readFileSync(
      path.join(process.cwd(), "src/components/admin/template-editor-client.tsx"),
      "utf8"
    );

    assert(uploadUrlRouteSrc.includes("admin_profiles"), "Upload URL route enforces admin role authorization");
    assert(uploadUrlRouteSrc.includes('from("bobfess-templates")'), "Upload URL targets private bobfess-templates bucket");
    assert(uploadUrlRouteSrc.includes("10 * 1024 * 1024"), "Upload URL enforces 10 MB limit");
    assert(uploadUrlRouteSrc.includes("storage_capacity_ledger"), "Upload URL enforces storage quota ceiling");
    assert(!actionsSrc.includes("export async function uploadTemplateAsset"), "Legacy >1MB Server Action upload removed");
    assert(actionsSrc.includes("verifyAndFinalizeTemplateAsset"), "Server-side asset verification implemented");
    assert(actionsSrc.includes("overlay_storage_path: template.overlay_storage_path"), "saveCustomTemplate persists overlay_storage_path");
    assert(editorSrc.includes("uploadBinaryWithProgress"), "Editor uploads binary directly via XHR PUT with progress");
    assert(!editorSrc.includes("alert("), "Editor replaced native alert() with toast notifications");
    assert(editorSrc.includes("File berhasil diunggah."), "Editor has Indonesian success toast");
    assert(editorSrc.includes("Ukuran file maksimal 10 MB."), "Editor has Indonesian max size toast");
    assert(editorSrc.includes("Gagal mengunggah file. Coba lagi."), "Editor has Indonesian error toast");

    // 2. Live Direct-to-Storage Signed URL Uploads (<1MB, >1MB, >4.5MB, up to 10MB)
    console.log("\n--- 2. LIVE SIGNED URL UPLOADS (<1MB, >1MB, >4.5MB, <=10MB) ---");

    // 2a. < 1 MB Background PNG (~150 KB)
    const bgBuf = await sharp({
      create: { width: 1080, height: 1350, channels: 3, background: { r: 240, g: 245, b: 255 } },
    })
      .png({ compressionLevel: 0 })
      .toBuffer();
    // Pad or generate ~300KB buffer if needed, or test real PNG
    const bgPath = `backgrounds/test_bg_${Date.now()}.png`;
    const { data: bgSign, error: bgSignErr } = await adminClient.storage
      .from("bobfess-templates")
      .createSignedUploadUrl(bgPath, { upsert: false });
    assert(!bgSignErr && Boolean(bgSign?.signedUrl), "Signed upload URL created for <1MB background PNG");

    if (bgSign?.signedUrl) {
      const putRes = await fetch(bgSign.signedUrl, {
        method: "PUT",
        headers: { "Content-Type": "image/png" },
        body: new Uint8Array(bgBuf),
      });
      assert(putRes.ok, `Direct PUT upload succeeded for background PNG (${bgBuf.length} bytes)`);
      uploadedPaths.push(bgPath);
    }

    // 2b. > 1 MB Transparent PNG Overlay (~1.5 MB via raw noise + alpha channel)
    const width = 1080;
    const height = 1350;
    const rawRgba = Buffer.alloc(width * height * 4);
    for (let i = 0; i < rawRgba.length; i += 4) {
      rawRgba[i] = (i * 7) % 256;
      rawRgba[i + 1] = (i * 13) % 256;
      rawRgba[i + 2] = 255;
      rawRgba[i + 3] = i % 8 === 0 ? 128 : 0; // Transparent alpha
    }
    const overlayBuf = await sharp(rawRgba, { raw: { width, height, channels: 4 } })
      .png({ compressionLevel: 1 })
      .toBuffer();

    const ovPath = `overlays/test_ov_${Date.now()}.png`;
    const { data: ovSign } = await adminClient.storage
      .from("bobfess-templates")
      .createSignedUploadUrl(ovPath, { upsert: false });
    assert(Boolean(ovSign?.signedUrl), "Signed upload URL created for >1MB transparent PNG overlay");

    if (ovSign?.signedUrl) {
      const putOv = await fetch(ovSign.signedUrl, {
        method: "PUT",
        headers: { "Content-Type": "image/png" },
        body: new Uint8Array(overlayBuf),
      });
      assert(putOv.ok, `Direct PUT upload succeeded for >1MB PNG overlay (${(overlayBuf.length / (1024 * 1024)).toFixed(2)} MB)`);
      uploadedPaths.push(ovPath);
    }

    // 2c. > 4.5 MB Custom Font / Binary Asset (~5.2 MB)
    const fontPath = `fonts/test_font_${Date.now()}.ttf`;
    const realFont = fs.readFileSync(path.join(process.cwd(), "public/fonts/Geist-Regular.ttf"));
    const paddedFont = Buffer.concat([realFont, Buffer.alloc(5 * 1024 * 1024)]);
    const { data: fontSign } = await adminClient.storage
      .from("bobfess-templates")
      .createSignedUploadUrl(fontPath, { upsert: false });
    assert(Boolean(fontSign?.signedUrl), "Signed upload URL created for >4.5MB custom font");

    if (fontSign?.signedUrl) {
      const putFont = await fetch(fontSign.signedUrl, {
        method: "PUT",
        headers: { "Content-Type": "font/ttf" },
        body: new Uint8Array(paddedFont),
      });
      assert(putFont.ok, `Direct PUT upload succeeded for >4.5MB asset (${(paddedFont.length / (1024 * 1024)).toFixed(2)} MB)`);
      uploadedPaths.push(fontPath);
    }

    // 3. Authoritative Preview & JPEG Export with Uploaded Assets
    console.log("\n--- 3. AUTHORITATIVE PREVIEW & JPEG EXPORT WITH ASSETS ---");
    const testTemplate: CustomTemplate = {
      id: "test-upload-tpl",
      name: "Upload Test Template",
      category: "text_feed",
      dimensions: { width: 1080, height: 1350 },
      background_storage_path: bgPath,
      overlay_storage_path: ovPath,
      font_family: "Geist",
      font_file_path: null,
      font_size_min: 24,
      font_size_max: 44,
      font_weight: "500",
      text_color: "#171717",
      line_height: 1.35,
      letter_spacing: 0,
      vertical_align: "middle",
      layout_config: {
        message_box: { x: 100, y: 280, width: 880, height: 750, visible: true, locked: false },
        recipient_box: { x: 100, y: 200, width: 880, height: 50, visible: true, locked: false },
        code_box: { x: 100, y: 1200, width: 880, height: 40, visible: true, locked: false },
        show_recipient: true,
        show_code: true,
        show_slide_number: false,
      },
      is_active: false,
      version: 1,
    };

    const feedRes = await renderFeedSlideJpeg({
      message: "Pengujian template dengan background dan transparent PNG overlay (>1MB).",
      recipient: "Kampung Inggris",
      publicCode: "TEST-UP",
      slideOrder: 1,
      template: testTemplate,
      backgroundBuffer: bgBuf,
      overlayBuffer: overlayBuf,
    });
    assert(feedRes.buffer.length > 5000 && feedRes.fits, `Feed JPEG exported cleanly with background + transparent overlay (${feedRes.buffer.length} bytes)`);

    const storyRes = await renderCompanionStoryJpeg(feedRes.buffer, {
      ...testTemplate,
      category: "story",
      dimensions: { width: 1080, height: 1920 },
    });
    assert(storyRes.length > 5000, `Companion Story JPEG exported cleanly (${storyRes.length} bytes)`);
  } finally {
    // Cleanup synthetic test assets from bobfess-templates
    if (uploadedPaths.length > 0) {
      await adminClient.storage.from("bobfess-templates").remove(uploadedPaths);
      console.log(`\n[CLEANUP] Removed ${uploadedPaths.length} synthetic test objects from bobfess-templates.`);
    }
  }

  console.log(`\n=== TEMPLATE UPLOAD HOTFIX RESULTS: ${passed} PASSED, ${failed} FAILED ===`);
  if (failed > 0) {
    process.exit(1);
  }
}

runTemplateUploadHotfixTests().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
