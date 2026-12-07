import assert from "node:assert/strict";
import fs from "node:fs";
import sharp from "sharp";
import { createAdminSupabaseClient } from "../src/lib/supabase/admin";
import {
  issueUploadSessionToken,
  verifyUploadSessionToken,
  consumeUploadSessionForSubmission,
} from "../src/lib/security/upload-auth";
import { getClientHmac } from "../src/lib/security/rate-limit";
import { IMAGE_BUCKET } from "../src/lib/storage/storage-manager";

async function main() {
  console.log("=== PHASE 10A PHOTO UPLOAD & UNIFIED GLASS ACCEPTANCE SUITE ===\n");
  const supabase = createAdminSupabaseClient();

  // 1. Unit tests for uploadSessionToken lifecycle (issue, verify, client mismatch, tamper, replay)
  const clientA = getClientHmac("203.0.113.10", "Mozilla/5.0 TestAgent");
  const clientB = getClientHmac("203.0.113.11", "Mozilla/5.0 OtherAgent");

  const token = issueUploadSessionToken(clientA);
  const validCheck = verifyUploadSessionToken(token, clientA);
  assert.equal(validCheck.valid, true, "Valid uploadSessionToken should verify for matching client");

  const mismatchCheck = verifyUploadSessionToken(token, clientB);
  assert.equal(mismatchCheck.valid, false, "Token must reject mismatched client HMAC");

  const tamperedToken = `${token.slice(0, -4)}AAAA`;
  assert.equal(verifyUploadSessionToken(tamperedToken, clientA).valid, false, "Tampered token must fail");

  // Single-use final-submission grant consumption + replay protection
  const firstConsume = await consumeUploadSessionForSubmission(supabase, token, clientA);
  assert.equal(firstConsume.success, true, "First grant consumption should succeed");

  const replayConsume = await consumeUploadSessionForSubmission(supabase, token, clientA);
  assert.equal(replayConsume.success, false, "Replayed uploadSessionToken must be rejected");

  // 2. Verify UI source enforces required Indonesian upload UX & failure blocking
  const mediaSrc = fs.readFileSync("src/components/public/media-attachment.tsx", "utf8");
  const formSrc = fs.readFileSync("src/components/public/submission-form.tsx", "utf8");
  assert.ok(mediaSrc.includes("Mengunggah foto..."), "Missing uploading copy");
  assert.ok(mediaSrc.includes("Foto siap dikirim."), "Missing success copy");
  assert.ok(mediaSrc.includes("Foto gagal diunggah. Coba lagi, ya."), "Missing failure copy");
  assert.ok(mediaSrc.includes("Coba lagi"), "Missing retry button");
  assert.ok(mediaSrc.includes("/api/media/release"), "Missing release reservation call");
  assert.ok(formSrc.includes("hasFailedMediaUpload"), "Form must block submission on failed media upload");

  // 3. Verify live storage reservation + signed URL PUT for PNG (~183 KB) and JPEG
  const pngBuffer = await sharp({
    create: { width: 800, height: 800, channels: 4, background: { r: 37, g: 99, b: 235, alpha: 1 } },
  })
    .png()
    .toBuffer();

  const jpegBuffer = await sharp({
    create: { width: 800, height: 800, channels: 3, background: { r: 220, g: 238, b: 255 } },
  })
    .jpeg({ quality: 85 })
    .toBuffer();

  const pngToken = `test_png_${Date.now()}`;
  const jpegToken = `test_jpg_${Date.now()}`;
  const pngPath = `incoming/images/${pngToken}.png`;
  const jpegPath = `incoming/images/${jpegToken}.jpg`;

  const createdPaths: string[] = [];
  const createdTokens: string[] = [];

  try {
    for (const item of [
      { token: pngToken, path: pngPath, mime: "image/png", buf: pngBuffer },
      { token: jpegToken, path: jpegPath, mime: "image/jpeg", buf: jpegBuffer },
    ]) {
      const { data: resData, error: resErr } = await supabase.rpc("reserve_storage_capacity_atomic", {
        p_token: item.token,
        p_path: item.path,
        p_media_type: "image",
        p_mime: item.mime,
        p_client_hash: clientA,
        p_ttl_seconds: 300,
      });
      assert.ifError(resErr);
      assert.equal(resData?.[0]?.allowed, true, `Reservation failed for ${item.mime}`);
      createdTokens.push(item.token);

      const { data: signed, error: signErr } = await supabase.storage
        .from(IMAGE_BUCKET)
        .createSignedUploadUrl(item.path, { upsert: false });
      assert.ifError(signErr);
      assert.ok(signed?.signedUrl, `Missing signed URL for ${item.mime}`);

      const putRes = await fetch(signed.signedUrl, {
        method: "PUT",
        headers: { "Content-Type": item.mime },
        body: new Uint8Array(item.buf),
      });
      assert.equal(putRes.ok, true, `Signed PUT upload failed for ${item.mime}: ${putRes.status}`);
      createdPaths.push(item.path);
    }

    // Verify both uploaded files exist in bobfess-images bucket
    const { data: listed } = await supabase.storage.from(IMAGE_BUCKET).list("incoming/images", {
      search: "test_",
    });
    const names = new Set((listed || []).map((f) => f.name));
    assert.equal(names.has(`${pngToken}.png`), true, "Uploaded PNG not found in bobfess-images");
    assert.equal(names.has(`${jpegToken}.jpg`), true, "Uploaded JPEG not found in bobfess-images");

    console.log("[PASS] Signed URL PNG & JPEG direct uploads persisted to bobfess-images");
  } finally {
    if (createdPaths.length > 0) {
      await supabase.storage.from(IMAGE_BUCKET).remove(createdPaths);
    }
    for (const t of createdTokens) {
      await supabase.rpc("release_storage_reservation_atomic", { p_token: t });
    }
    // Clean up replay key
    await supabase.from("idempotency_keys").delete().like("key", "upload_grant:%");
  }

  console.log("✅ Phase 10A Photo Upload & Security Lifecycle Suite PASSED!");
}

main().catch((err) => {
  console.error("❌ Phase 10A test failed:", err);
  process.exit(1);
});
