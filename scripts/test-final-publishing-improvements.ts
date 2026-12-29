import assert from "node:assert/strict";
import sharp from "sharp";
import { createAdminSupabaseClient } from "../src/lib/supabase/admin";
import { IMAGE_BUCKET } from "../src/lib/storage/storage-manager";
import { generateAndPersistPublicationAssets } from "../src/lib/rendering/publication-asset-generator";
import { renderFeedSlideJpeg } from "../src/lib/rendering/template-renderer";
import {
  BUILT_IN_DEFAULT_INSTAGRAM_CAPTION,
  resolveInstagramCaption,
} from "../src/lib/instagram/caption-resolver";
import { formatThreadsPayload } from "../src/lib/threads/threads-formatter";
import { prepareThreadsSlideMedia } from "../src/lib/threads/threads-media";
import { executeMultiPlatformPublishing } from "../src/lib/publishing/multi-platform-orchestrator";
import { CustomTemplate } from "../src/lib/types/template";

async function sampleRgbAt(jpegBuf: Buffer, x: number, y: number): Promise<[number, number, number]> {
  const { data } = await sharp(jpegBuf)
    .extract({ left: x, top: y, width: 1, height: 1 })
    .raw()
    .toBuffer({ resolveWithObject: true });
  return [data[0], data[1], data[2]];
}

async function createSolidImage(
  w: number,
  h: number,
  color: { r: number; g: number; b: number },
  format: "jpeg" | "png" | "webp",
  exifOrientation?: number
): Promise<Buffer> {
  let pipeline = sharp({
    create: { width: w, height: h, channels: 3, background: color },
  });
  if (exifOrientation) {
    pipeline = pipeline.withMetadata({ orientation: exifOrientation });
  }
  if (format === "png") return pipeline.png().toBuffer();
  if (format === "webp") return pipeline.webp().toBuffer();
  return pipeline.jpeg({ quality: 92 }).toBuffer();
}

async function main() {
  console.log("=== FINAL PUBLISHING IMPROVEMENTS REGRESSION SUITE (7A–7E) ===\n");
  const sb = createAdminSupabaseClient();

  const { data: activeTemplates } = await sb.from("templates").select("*").eq("is_active", true);
  const photoTpl = activeTemplates?.find((t) => t.category === "photo_feed") as unknown as CustomTemplate;
  assert.ok(photoTpl?.layout_config?.media_box, "Active photo_feed template must have media_box");
  const mBox = photoTpl.layout_config.media_box!;
  const centerX = Math.round(mBox.x + mBox.width / 2);
  const centerY = Math.round(mBox.y + mBox.height / 2);

  // =========================================================================
  // 7A. IMAGE TESTS (Aspect Ratios, EXIF, Contain White Padding, Missing/Corrupt)
  // =========================================================================
  const aspectCases: Array<{
    name: string;
    w: number;
    h: number;
    color: { r: number; g: number; b: number };
    fmt: "jpeg" | "png" | "webp";
    exif?: number;
    checkSidePaddingWhite?: boolean;
  }> = [
    { name: "Landscape 16:9", w: 1280, h: 720, color: { r: 210, g: 45, b: 45 }, fmt: "jpeg" },
    { name: "Landscape 4:3", w: 800, h: 600, color: { r: 45, g: 165, b: 65 }, fmt: "png" },
    { name: "Square 1:1", w: 800, h: 800, color: { r: 45, g: 95, b: 210 }, fmt: "webp", checkSidePaddingWhite: true },
    { name: "Portrait 4:5", w: 800, h: 1000, color: { r: 185, g: 75, b: 195 }, fmt: "jpeg", checkSidePaddingWhite: true },
    { name: "Portrait 9:16", w: 720, h: 1280, color: { r: 25, g: 145, b: 175 }, fmt: "jpeg", checkSidePaddingWhite: true },
    { name: "EXIF Orientation 6 (90deg)", w: 1200, h: 800, color: { r: 220, g: 135, b: 30 }, fmt: "jpeg", exif: 6, checkSidePaddingWhite: true },
  ];

  for (const tc of aspectCases) {
    const imgBuf = await createSolidImage(tc.w, tc.h, tc.color, tc.fmt, tc.exif);
    const rendered = await renderFeedSlideJpeg({
      message: `Aspect test: ${tc.name}`,
      publicCode: "TEST-ASPECT",
      template: photoTpl,
      photoBuffer: imgBuf,
      fitModeOverride: "contain",
    });

    assert.equal(rendered.photoComposited, true, `${tc.name}: photoComposited must be true`);
    assert.equal(rendered.fits, true, `${tc.name}: text must fit`);
    const meta = await sharp(rendered.buffer).metadata();
    assert.equal(meta.width, 1080);
    assert.equal(meta.height, 1350);

    // Center pixel must match uploaded photo color (not black/empty)
    const [cr, cg, cb] = await sampleRgbAt(rendered.buffer, centerX, centerY);
    assert.ok(
      Math.abs(cr - tc.color.r) < 30 && Math.abs(cg - tc.color.g) < 30 && Math.abs(cb - tc.color.b) < 30,
      `${tc.name}: center pixel RGB(${cr},${cg},${cb}) must match (${tc.color.r},${tc.color.g},${tc.color.b})`
    );

    // Side padding in contain mode must be white template background (no black bars!)
    if (tc.checkSidePaddingWhite) {
      const leftPadX = Math.round(mBox.x + 8);
      const [lr, lg, lb] = await sampleRgbAt(rendered.buffer, leftPadX, centerY);
      assert.ok(
        lr > 235 && lg > 235 && lb > 235,
        `${tc.name}: contain side padding must be white (>235), got RGB(${lr},${lg},${lb})`
      );
    }
  }
  console.log("[PASS] 7A: Landscape 16:9, 4:3, Square 1:1, Portrait 4:5, 9:16, EXIF & white contain padding verified");

  // =========================================================================
  // 7D. CAPTION TESTS
  // =========================================================================
  assert.equal(
    resolveInstagramCaption({ batchCaption: "  Custom admin caption  ", configuredDefaultCaption: "Default DB" }),
    "Custom admin caption"
  );
  assert.equal(
    resolveInstagramCaption({ batchCaption: "", configuredDefaultCaption: "Configured Default" }),
    "Configured Default"
  );
  assert.equal(
    resolveInstagramCaption({ batchCaption: "   \n\t  ", configuredDefaultCaption: "Configured Default" }),
    "Configured Default"
  );
  assert.equal(
    resolveInstagramCaption({ batchCaption: "   ", configuredDefaultCaption: "   " }),
    BUILT_IN_DEFAULT_INSTAGRAM_CAPTION
  );
  assert.equal(
    resolveInstagramCaption({ batchCaption: null, configuredDefaultCaption: null }),
    BUILT_IN_DEFAULT_INSTAGRAM_CAPTION
  );
  assert.equal(
    resolveInstagramCaption({ configuredDefaultCaption: "Caption bawaan", fessText: " Isi fess 🗿 " }),
    "Isi fess 🗿\n\nCaption bawaan"
  );
  // Threads payload must remain unaffected by Instagram caption
  const threadsOnly = formatThreadsPayload({
    submission: { public_code: "TEST-CAP", message: "Halo warga Pare!" },
    slides: [{ slide_order: 1, message: "Halo warga Pare!" }],
  });
  assert.equal(threadsOnly.rootPost.text, "Halo warga Pare!");
  assert.ok(!threadsOnly.rootPost.text.includes("#BOBFESS"));
  assert.ok(!threadsOnly.rootPost.text.includes("#KampungInggrisFess"));
  console.log("[PASS] 7D: Caption priority, whitespace handling, built-in fallback & Threads isolation verified");

  // =========================================================================
  // DB-backed E2E tests (7B Carousel Font, 7C Threads Media, 7E Asset Verification)
  // =========================================================================
  const createdSubIds: string[] = [];
  const createdStoragePaths: string[] = [];
  const createdPublishedPaths: string[] = [];

  async function createSyntheticSub(params: {
    code: string;
    slides: Array<{ order: number; message: string; img?: { buf: Buffer; mime: string; ext: string } | "MISSING" | "CORRUPT" }>;
  }) {
    const { data: sub, error: sErr } = await sb
      .from("submissions")
      .insert({
        public_code: params.code,
        message: params.slides[0].message,
        status: "approved",
        moderation_status: "approved",
      })
      .select()
      .single();
    if (sErr || !sub) throw new Error(`Insert sub failed: ${sErr?.message}`);
    createdSubIds.push(sub.id);

    const slideRows: Array<{ id: string; slide_order: number; message: string }> = [];
    for (const sl of params.slides) {
      const { data: slideRow, error: slErr } = await sb
        .from("submission_slides")
        .insert({ submission_id: sub.id, slide_order: sl.order, message: sl.message })
        .select()
        .single();
      if (slErr || !slideRow) throw new Error(`Insert slide failed: ${slErr?.message}`);
      slideRows.push(slideRow);

      if (sl.img === "MISSING") {
        await sb.from("media_assets").insert({
          submission_id: sub.id,
          slide_id: slideRow.id,
          storage_path: `${IMAGE_BUCKET}/incoming/images/nonexistent_${Date.now()}.jpg`,
          mime_type: "image/jpeg",
          size_bytes: 1234,
          status: "approved",
        });
      } else if (sl.img === "CORRUPT") {
        const cPath = `incoming/images/test_corrupt_${Date.now()}_${sl.order}.jpg`;
        await sb.storage.from(IMAGE_BUCKET).upload(cPath, Buffer.from("not-an-image"), { contentType: "image/jpeg" });
        createdStoragePaths.push(cPath);
        await sb.from("media_assets").insert({
          submission_id: sub.id,
          slide_id: slideRow.id,
          storage_path: `${IMAGE_BUCKET}/${cPath}`,
          mime_type: "image/jpeg",
          size_bytes: 12,
          status: "approved",
        });
      } else if (sl.img) {
        const upPath = `incoming/images/test_final_${Date.now()}_${sl.order}.${sl.img.ext}`;
        const { error: uErr } = await sb.storage.from(IMAGE_BUCKET).upload(upPath, sl.img.buf, { contentType: sl.img.mime });
        if (uErr) throw new Error(`Upload failed: ${uErr.message}`);
        createdStoragePaths.push(upPath);
        await sb.from("media_assets").insert({
          submission_id: sub.id,
          slide_id: slideRow.id,
          storage_path: `${IMAGE_BUCKET}/${upPath}`,
          mime_type: sl.img.mime,
          size_bytes: sl.img.buf.length,
          status: "approved",
        });
      }
    }
    return { sub, slideRows };
  }

  try {
    const portraitWithExif = await sharp({
      create: { width: 720, height: 1280, channels: 3, background: { r: 30, g: 130, b: 170 } },
    })
      .withMetadata({ exif: { IFD0: { Make: "TestPhone", Software: "GPS-Test" } } })
      .jpeg({ quality: 90 })
      .toBuffer();

    const landscapeImg = await createSolidImage(1280, 720, { r: 200, g: 80, b: 40 }, "jpeg");

    const shortMsg = "Halo Pare! Pagi ini cerah sekali.";
    const longMsg =
      "Kadang proses belajar itu terasa lambat banget, tapi percayalah setiap hari yang kamu lewati di Kampung Inggris selalu menambah keberanian baru untuk berbicara lebih lancar dan percaya diri di depan orang banyak. Tetap semangat ya!";
    const near500Msg = "A".repeat(40) + " " + "Kata ".repeat(75) + "akhir."; // ~420 chars

    // 7B Carousel font tests
    const carouselCases = [
      {
        name: "Two text-only slides (short + long)",
        slides: [
          { order: 1, message: shortMsg },
          { order: 2, message: longMsg },
        ],
      },
      {
        name: "Photo Feed followed by Text Feed (long + short)",
        slides: [
          { order: 1, message: longMsg, img: { buf: portraitWithExif, mime: "image/jpeg", ext: "jpg" } },
          { order: 2, message: shortMsg },
        ],
      },
      {
        name: "Text Feed followed by Photo Feed (short + long)",
        slides: [
          { order: 1, message: shortMsg },
          { order: 2, message: longMsg, img: { buf: landscapeImg, mime: "image/jpeg", ext: "jpg" } },
        ],
      },
      {
        name: "Two Photo Feed slides near 500-char limit",
        slides: [
          { order: 1, message: near500Msg, img: { buf: portraitWithExif, mime: "image/jpeg", ext: "jpg" } },
          { order: 2, message: shortMsg, img: { buf: landscapeImg, mime: "image/jpeg", ext: "jpg" } },
        ],
      },
    ];

    for (const cc of carouselCases) {
      const { sub } = await createSyntheticSub({
        code: `TEST-FONT-${Date.now().toString().slice(-5)}`,
        slides: cc.slides,
      });

      const res = await generateAndPersistPublicationAssets({
        submissionId: sub.id,
        fitModeOverride: "contain",
      });

      assert.equal(res.success, true, `${cc.name} must succeed: ${res.validationError || res.error}`);
      assert.ok(res.measuredFontSizes && res.measuredFontSizes.length === 2);
      const expectedMin = Math.min(res.measuredFontSizes[0].fontSize, res.measuredFontSizes[1].fontSize);
      assert.equal(
        res.sharedFontSize,
        expectedMin,
        `${cc.name}: sharedFontSize (${res.sharedFontSize}) must equal smallest individual size (${expectedMin})`
      );
      assert.equal(res.feedAssetPaths?.length, 2);
      createdPublishedPaths.push(...(res.feedAssetPaths || []));
      if (res.storyAssetPath) createdPublishedPaths.push(res.storyAssetPath);

      // 7E: Verify persisted JPEG assets exist and have exact dimensions
      for (const fp of res.feedAssetPaths || []) {
        const { data: blob } = await sb.storage.from("bobfess-published").download(fp);
        assert.ok(blob, `Persisted feed asset ${fp} must download`);
        const meta = await sharp(Buffer.from(await blob.arrayBuffer())).metadata();
        assert.equal(meta.width, 1080);
        assert.equal(meta.height, 1350);
      }
    }
    console.log("[PASS] 7B & 7E: All carousel shared font-size cases & persisted asset verification passed");

    // 7C. Threads tests: both slides with distinct photos, EXIF stripped, aspect ratio preserved, fail-closed on missing photo
    const { sub: threadsDualSub, slideRows: dualSlides } = await createSyntheticSub({
      code: `TEST-TH-DUAL-${Date.now().toString().slice(-5)}`,
      slides: [
        { order: 1, message: "Slide 1 portrait", img: { buf: portraitWithExif, mime: "image/jpeg", ext: "jpg" } },
        { order: 2, message: "Slide 2 landscape", img: { buf: landscapeImg, mime: "image/jpeg", ext: "jpg" } },
      ],
    });

    const { data: dualMedia } = await sb.from("media_assets").select("*").eq("submission_id", threadsDualSub.id);
    const th1 = await prepareThreadsSlideMedia(sb, {
      submissionId: threadsDualSub.id,
      publicCode: threadsDualSub.public_code,
      slideId: dualSlides[0].id,
      slideOrder: 1,
      totalSlides: 2,
      hasExplicitSlides: true,
      mediaAssets: dualMedia || [],
      dryRun: true,
    });
    const th2 = await prepareThreadsSlideMedia(sb, {
      submissionId: threadsDualSub.id,
      publicCode: threadsDualSub.public_code,
      slideId: dualSlides[1].id,
      slideOrder: 2,
      totalSlides: 2,
      hasExplicitSlides: true,
      mediaAssets: dualMedia || [],
      dryRun: true,
    });

    assert.equal(th1.success, true);
    assert.equal(th1.media?.hasPhoto, true);
    assert.equal(th1.media?.width, 720);
    assert.equal(th1.media?.height, 1280);
    const th1Meta = await sharp(th1.media!.sanitizedBuffer!).metadata();
    assert.equal(th1Meta.exif, undefined, "Threads Slide 1 image must have EXIF stripped");

    assert.equal(th2.success, true);
    assert.equal(th2.media?.hasPhoto, true);
    assert.equal(th2.media?.width, 1280);
    assert.equal(th2.media?.height, 720);

    // Fail-closed Threads test when image download fails (missing storage object)
    const { sub: threadsMissingSub, slideRows: missingSlides } = await createSyntheticSub({
      code: `TEST-TH-MISS-${Date.now().toString().slice(-5)}`,
      slides: [{ order: 1, message: "Missing photo test", img: "MISSING" }],
    });
    const { data: missingMedia } = await sb.from("media_assets").select("*").eq("submission_id", threadsMissingSub.id);
    const thMiss = await prepareThreadsSlideMedia(sb, {
      submissionId: threadsMissingSub.id,
      publicCode: threadsMissingSub.public_code,
      slideId: missingSlides[0].id,
      slideOrder: 1,
      totalSlides: 1,
      hasExplicitSlides: true,
      mediaAssets: missingMedia || [],
      dryRun: true,
    });
    assert.equal(thMiss.success, false, "Missing Threads photo must fail closed");

    // Verify orchestrator dryRun excludes TEST-* from live publishing
    const { data: testBatch } = await sb
      .from("publication_batches")
      .insert({ submission_id: threadsDualSub.id, scheduled_time: new Date().toISOString(), status: "scheduled" })
      .select()
      .single();
    if (testBatch) {
      await assert.rejects(
        () => executeMultiPlatformPublishing({ batchId: testBatch.id, dryRun: true }),
        /excluded from live publishing/i
      );
      await sb.from("publication_batches").delete().eq("id", testBatch.id);
    }

    console.log("[PASS] 7C: Threads photo attachment, aspect preservation, EXIF stripping & fail-closed checks passed");
    console.log("\n✅ ALL FINAL PUBLISHING IMPROVEMENTS REGRESSION TESTS PASSED!");
  } finally {
    if (createdPublishedPaths.length > 0) {
      await sb.storage.from("bobfess-published").remove(createdPublishedPaths);
    }
    if (createdStoragePaths.length > 0) {
      await sb.storage.from(IMAGE_BUCKET).remove(createdStoragePaths);
    }
    for (const id of createdSubIds) {
      await sb.from("submissions").delete().eq("id", id);
    }
  }
}

main().catch((err) => {
  console.error("\n❌ Final publishing regression suite failed:", err);
  process.exit(1);
});
