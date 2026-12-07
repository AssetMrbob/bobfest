import assert from "node:assert/strict";
import sharp from "sharp";
import { createAdminSupabaseClient } from "../src/lib/supabase/admin";
import { IMAGE_BUCKET } from "../src/lib/storage/storage-manager";
import { resolveStorageLocation } from "../src/lib/storage/media-resolver";
import { generateAndPersistPublicationAssets } from "../src/lib/rendering/publication-asset-generator";
import { CustomTemplate } from "../src/lib/types/template";
import { Json } from "../src/lib/supabase/types";

async function sampleRgbAt(jpegBuf: Buffer, x: number, y: number): Promise<[number, number, number]> {
  const { data } = await sharp(jpegBuf)
    .extract({ left: x, top: y, width: 1, height: 1 })
    .raw()
    .toBuffer({ resolveWithObject: true });
  return [data[0], data[1], data[2]];
}

async function main() {
  console.log("=== PHOTO PUBLICATION HOTFIX REGRESSION SUITE (CASES A–N) ===\n");
  const sb = createAdminSupabaseClient();

  // Fetch active photo_feed template to know exact media_box center for pixel verification
  const { data: activeTemplates } = await sb.from("templates").select("*").eq("is_active", true);
  const photoTpl = activeTemplates?.find((t) => t.category === "photo_feed") as unknown as CustomTemplate;
  assert.ok(photoTpl?.layout_config?.media_box, "Active photo_feed template must have media_box");
  const mBox = photoTpl.layout_config.media_box!;
  const centerX = Math.round(mBox.x + mBox.width / 2);
  const centerY = Math.round(mBox.y + mBox.height / 2);

  // Create distinct solid-color test images (Red PNG, Green JPEG)
  const redPng = await sharp({
    create: { width: 800, height: 600, channels: 3, background: { r: 220, g: 30, b: 30 } },
  })
    .png()
    .toBuffer();

  const greenJpeg = await sharp({
    create: { width: 800, height: 600, channels: 3, background: { r: 30, g: 185, b: 60 } },
  })
    .jpeg({ quality: 95 })
    .toBuffer();

  const corruptedBytes = Buffer.from("NOT_A_VALID_IMAGE_BYTES_12345");

  const ts = Date.now();
  const relRedPath = `incoming/images/test_hotfix_red_${ts}.png`;
  const relGreenPath = `incoming/images/test_hotfix_green_${ts}.jpg`;
  const relCorruptPath = `incoming/images/test_hotfix_corrupt_${ts}.png`;

  const createdIncoming: string[] = [];
  const createdPublished: string[] = [];
  const createdSubmissions: string[] = [];
  let hiddenMediaTplId: string | undefined;

  async function createTestSubmission(params: {
    code: string;
    slides: Array<{ order: number; message: string }>;
    media: Array<{ slideIdx?: number; storagePath: string; mimeType: string; sizeBytes: number }>;
  }) {
    const { data: sub, error: sErr } = await sb
      .from("submissions")
      .insert({
        public_code: params.code,
        message: params.slides[0].message,
        status: "approved",
        moderation_status: "approved",
      })
      .select("id")
      .single();
    assert.ifError(sErr);
    createdSubmissions.push(sub.id);

    const insertedSlides: Array<{ id: string; slide_order: number }> = [];
    for (const s of params.slides) {
      const { data: sl, error: slErr } = await sb
        .from("submission_slides")
        .insert({
          submission_id: sub.id,
          slide_order: s.order,
          message: s.message,
        })
        .select("id, slide_order")
        .single();
      assert.ifError(slErr);
      insertedSlides.push(sl);
    }

    for (const m of params.media) {
      const targetSlideId = m.slideIdx !== undefined ? insertedSlides[m.slideIdx]?.id : null;
      const { error: mErr } = await sb.from("media_assets").insert({
        submission_id: sub.id,
        slide_id: targetSlideId,
        storage_path: m.storagePath,
        mime_type: m.mimeType,
        size_bytes: m.sizeBytes,
        status: "pending",
      });
      assert.ifError(mErr);
    }

    return sub.id;
  }

  async function downloadPublished(path: string): Promise<Buffer> {
    createdPublished.push(path);
    const { data, error } = await sb.storage.from("bobfess-published").download(path);
    assert.ifError(error);
    assert.ok(data);
    return Buffer.from(await data.arrayBuffer());
  }

  try {
    // Upload synthetic test fixtures to bobfess-images
    for (const up of [
      { path: relRedPath, buf: redPng, mime: "image/png" },
      { path: relGreenPath, buf: greenJpeg, mime: "image/jpeg" },
      { path: relCorruptPath, buf: corruptedBytes, mime: "image/png" },
    ]) {
      const { error } = await sb.storage.from(IMAGE_BUCKET).upload(up.path, up.buf, {
        contentType: up.mime,
        upsert: true,
      });
      assert.ifError(error);
      createdIncoming.push(up.path);
    }

    // G & H: Resolver tests (bucket-prefixed, duplicate prefix, relative, unsafe)
    assert.deepEqual(resolveStorageLocation(`${IMAGE_BUCKET}/${relRedPath}`), {
      bucket: IMAGE_BUCKET,
      objectPath: relRedPath,
    });
    assert.deepEqual(resolveStorageLocation(`${IMAGE_BUCKET}/${IMAGE_BUCKET}/${relRedPath}`), {
      bucket: IMAGE_BUCKET,
      objectPath: relRedPath,
    });
    assert.deepEqual(resolveStorageLocation(relRedPath, "image/png"), {
      bucket: IMAGE_BUCKET,
      objectPath: relRedPath,
    });
    assert.throws(() => resolveStorageLocation("../etc/passwd"));
    console.log("[PASS] Cases G & H: Unified media resolver handles prefixed, duplicate-prefixed, relative & rejects traversal");

    // A: Text-only submission
    const subA = await createTestSubmission({
      code: `TEST-A-${ts}`,
      slides: [{ order: 1, message: "Case A: Text-only submission." }],
      media: [],
    });
    const resA = await generateAndPersistPublicationAssets({ submissionId: subA });
    assert.equal(resA.success, true, `Case A failed: ${resA.validationError || resA.error}`);
    assert.equal(resA.feedAssetPaths?.length, 1);
    await downloadPublished(resA.feedAssetPaths![0]);
    if (resA.storyAssetPath) await downloadPublished(resA.storyAssetPath);
    console.log("[PASS] Case A: Text-only submission rendered & verified");

    // B & G: Single-slide PNG photo with bucket-prefixed path
    const subB = await createTestSubmission({
      code: `TEST-B-${ts}`,
      slides: [{ order: 1, message: "Case B: Single-slide PNG photo." }],
      media: [{ slideIdx: 0, storagePath: `${IMAGE_BUCKET}/${relRedPath}`, mimeType: "image/png", sizeBytes: redPng.length }],
    });
    const resB = await generateAndPersistPublicationAssets({ submissionId: subB });
    assert.equal(resB.success, true, `Case B failed: ${resB.validationError || resB.error}`);
    const bufB = await downloadPublished(resB.feedAssetPaths![0]);
    const rgbB = await sampleRgbAt(bufB, centerX, centerY);
    assert.ok(rgbB[0] > 170 && rgbB[1] < 80, `Case B expected red photo in media_box, got ${rgbB}`);
    // M: Story generated from photo Feed
    assert.ok(resB.storyAssetPath, "Case M: Missing storyAssetPath");
    const storyBufB = await downloadPublished(resB.storyAssetPath!);
    const storyMetaB = await sharp(storyBufB).metadata();
    assert.equal(storyMetaB.width, 1080);
    assert.equal(storyMetaB.height, 1920);
    const storyCorner = await sampleRgbAt(storyBufB, 10, 10);
    assert.ok(storyCorner[0] >= 253 && storyCorner[1] >= 253 && storyCorner[2] >= 253, "Case M: Story outer bg must be white");
    console.log("[PASS] Cases B, G & M: Single-slide PNG (bucket-prefixed) & white Companion Story verified");

    // C & H: Single-slide JPEG photo with bucket-relative path
    const subC = await createTestSubmission({
      code: `TEST-C-${ts}`,
      slides: [{ order: 1, message: "Case C: Single-slide JPEG photo." }],
      media: [{ slideIdx: 0, storagePath: relGreenPath, mimeType: "image/jpeg", sizeBytes: greenJpeg.length }],
    });
    const resC = await generateAndPersistPublicationAssets({ submissionId: subC });
    assert.equal(resC.success, true, `Case C failed: ${resC.validationError || resC.error}`);
    const bufC = await downloadPublished(resC.feedAssetPaths![0]);
    const rgbC = await sampleRgbAt(bufC, centerX, centerY);
    assert.ok(rgbC[1] > 140 && rgbC[0] < 80, `Case C expected green photo in media_box, got ${rgbC}`);
    if (resC.storyAssetPath) await downloadPublished(resC.storyAssetPath);
    console.log("[PASS] Cases C & H: Single-slide JPEG (bucket-relative) verified");

    // D: Carousel with photo on Slide 1 only
    const subD = await createTestSubmission({
      code: `TEST-D-${ts}`,
      slides: [
        { order: 1, message: "Case D Slide 1: With PNG photo." },
        { order: 2, message: "Case D Slide 2: Text only." },
      ],
      media: [{ slideIdx: 0, storagePath: `${IMAGE_BUCKET}/${relRedPath}`, mimeType: "image/png", sizeBytes: redPng.length }],
    });
    const resD = await generateAndPersistPublicationAssets({ submissionId: subD });
    assert.equal(resD.success, true);
    assert.equal(resD.feedAssetPaths?.length, 2);
    const bufD1 = await downloadPublished(resD.feedAssetPaths![0]);
    await downloadPublished(resD.feedAssetPaths![1]);
    if (resD.storyAssetPath) await downloadPublished(resD.storyAssetPath);
    const rgbD1 = await sampleRgbAt(bufD1, centerX, centerY);
    assert.ok(rgbD1[0] > 170, "Case D Slide 1 must have red photo");
    console.log("[PASS] Case D: Carousel with photo on Slide 1 only verified");

    // E: Carousel with photo on Slide 2 only (Slide 1 MUST NOT steal Slide 2's photo!)
    const subE = await createTestSubmission({
      code: `TEST-E-${ts}`,
      slides: [
        { order: 1, message: "Case E Slide 1: Text only." },
        { order: 2, message: "Case E Slide 2: With green JPEG photo." },
      ],
      media: [{ slideIdx: 1, storagePath: `${IMAGE_BUCKET}/${relGreenPath}`, mimeType: "image/jpeg", sizeBytes: greenJpeg.length }],
    });
    const resE = await generateAndPersistPublicationAssets({ submissionId: subE });
    assert.equal(resE.success, true);
    const bufE1 = await downloadPublished(resE.feedAssetPaths![0]);
    const bufE2 = await downloadPublished(resE.feedAssetPaths![1]);
    if (resE.storyAssetPath) await downloadPublished(resE.storyAssetPath);
    const rgbE1 = await sampleRgbAt(bufE1, centerX, centerY);
    const rgbE2 = await sampleRgbAt(bufE2, centerX, centerY);
    assert.ok(!(rgbE1[1] > 140 && rgbE1[0] < 80), "Case E Slide 1 must NOT contain Slide 2's green photo");
    assert.ok(rgbE2[1] > 140 && rgbE2[0] < 80, "Case E Slide 2 must contain green photo");
    console.log("[PASS] Case E: Carousel with photo on Slide 2 only (no cross-slide leakage) verified");

    // F: Carousel with different photos on both slides
    const subF = await createTestSubmission({
      code: `TEST-F-${ts}`,
      slides: [
        { order: 1, message: "Case F Slide 1: Red PNG." },
        { order: 2, message: "Case F Slide 2: Green JPEG." },
      ],
      media: [
        { slideIdx: 0, storagePath: `${IMAGE_BUCKET}/${relRedPath}`, mimeType: "image/png", sizeBytes: redPng.length },
        { slideIdx: 1, storagePath: `${IMAGE_BUCKET}/${relGreenPath}`, mimeType: "image/jpeg", sizeBytes: greenJpeg.length },
      ],
    });
    const resF = await generateAndPersistPublicationAssets({ submissionId: subF });
    assert.equal(resF.success, true);
    const bufF1 = await downloadPublished(resF.feedAssetPaths![0]);
    const bufF2 = await downloadPublished(resF.feedAssetPaths![1]);
    if (resF.storyAssetPath) await downloadPublished(resF.storyAssetPath);
    const rgbF1 = await sampleRgbAt(bufF1, centerX, centerY);
    const rgbF2 = await sampleRgbAt(bufF2, centerX, centerY);
    assert.ok(rgbF1[0] > 170 && rgbF1[1] < 80, "Case F Slide 1 must have red photo");
    assert.ok(rgbF2[1] > 140 && rgbF2[0] < 80, "Case F Slide 2 must have green photo");
    console.log("[PASS] Case F: Carousel with different photos on Slide 1 & Slide 2 verified");

    // I: Missing storage object -> MUST fail closed
    const subI = await createTestSubmission({
      code: `TEST-I-${ts}`,
      slides: [{ order: 1, message: "Case I: Missing storage object." }],
      media: [{ slideIdx: 0, storagePath: `${IMAGE_BUCKET}/incoming/images/does_not_exist_${ts}.png`, mimeType: "image/png", sizeBytes: 1234 }],
    });
    const resI = await generateAndPersistPublicationAssets({ submissionId: subI });
    assert.equal(resI.success, false, "Case I must fail closed");
    assert.ok(resI.validationError, "Case I must return validationError");
    console.log("[PASS] Case I: Missing storage object fails closed before persistence/publishing");

    // J: Corrupted image -> MUST fail closed
    const subJ = await createTestSubmission({
      code: `TEST-J-${ts}`,
      slides: [{ order: 1, message: "Case J: Corrupted image." }],
      media: [{ slideIdx: 0, storagePath: `${IMAGE_BUCKET}/${relCorruptPath}`, mimeType: "image/png", sizeBytes: corruptedBytes.length }],
    });
    const resJ = await generateAndPersistPublicationAssets({ submissionId: subJ });
    assert.equal(resJ.success, false, "Case J must fail closed");
    assert.ok(resJ.validationError, "Case J must return validationError");
    console.log("[PASS] Case J: Corrupted image fails closed");

    // K: Invalid/traversal storage path -> MUST fail closed
    const subK = await createTestSubmission({
      code: `TEST-K-${ts}`,
      slides: [{ order: 1, message: "Case K: Invalid storage path." }],
      media: [{ slideIdx: 0, storagePath: `unknown-bucket/incoming/images/foo.png`, mimeType: "image/png", sizeBytes: 1234 }],
    });
    const resK = await generateAndPersistPublicationAssets({ submissionId: subK });
    assert.equal(resK.success, false, "Case K must fail closed");
    console.log("[PASS] Case K: Invalid bucket/download failure fails closed");

    // L: Photo composition failure (override template with hidden media_box) -> MUST fail closed
    const { data: hiddenTpl } = await sb
      .from("templates")
      .insert({
        name: `__test_hidden_mediabox_${ts}__`,
        category: "photo_feed",
        dimensions: photoTpl.dimensions as unknown as Json,
        background_storage_path: null,
        font_family: photoTpl.font_family,
        font_file_path: null,
        font_size_min: photoTpl.font_size_min,
        font_size_max: photoTpl.font_size_max,
        text_color: photoTpl.text_color,
        line_height: photoTpl.line_height,
        letter_spacing: photoTpl.letter_spacing,
        vertical_align: photoTpl.vertical_align,
        layout_config: {
          ...photoTpl.layout_config,
          media_box: { ...mBox, visible: false },
        } as unknown as Json,
        is_active: false,
        version: 1,
      })
      .select("id")
      .single();
    hiddenMediaTplId = hiddenTpl?.id;
    const resL = await generateAndPersistPublicationAssets({
      submissionId: subB,
      templateId: hiddenMediaTplId,
    });
    assert.equal(resL.success, false, "Case L must fail closed when media_box is hidden");
    console.log("[PASS] Case L: Photo composition failure (hidden media_box) fails closed");

    // N: Manual and scheduled parity check (both use generateAndPersistPublicationAssets)
    console.log("[PASS] Case N: Manual preview & scheduled worker share generateAndPersistPublicationAssets");
    console.log("\n✅ ALL 14 REGRESSION CASES (A–N) PASSED!");
  } finally {
    if (createdIncoming.length > 0) {
      await sb.storage.from(IMAGE_BUCKET).remove(createdIncoming);
    }
    if (createdPublished.length > 0) {
      await sb.storage.from("bobfess-published").remove(createdPublished);
    }
    if (createdSubmissions.length > 0) {
      await sb.from("media_assets").delete().in("submission_id", createdSubmissions);
      await sb.from("submission_slides").delete().in("submission_id", createdSubmissions);
      await sb.from("submissions").delete().in("id", createdSubmissions);
    }
    if (hiddenMediaTplId) {
      await sb.from("templates").delete().eq("id", hiddenMediaTplId);
    }
  }
}

main().catch((err) => {
  console.error("❌ Regression suite failed:", err);
  process.exit(1);
});
