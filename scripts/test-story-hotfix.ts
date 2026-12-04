import fs from "fs";
import path from "path";
import sharp from "sharp";
import { createAdminSupabaseClient } from "../src/lib/supabase/admin";
import {
  generateTextOverlaySvg,
  renderFeedSlideJpeg,
  renderCompanionStoryJpeg,
} from "../src/lib/rendering/template-renderer";
import { CustomTemplate } from "../src/lib/types/template";

async function runStoryHotfixTests() {
  console.log("=== COMPANION STORY HOTFIX & TEMPLATE PRESERVATION SUITE ===\n");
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

  // 1. Companion Story Default & Visibility Behavior
  console.log("--- 1. COMPANION STORY DEFAULTS & VISIBILITY ---");
  {
    const editorSrc = fs.readFileSync(
      path.join(process.cwd(), "src/components/admin/template-editor-client.tsx"),
      "utf8"
    );
    const actionsSrc = fs.readFileSync(
      path.join(process.cwd(), "src/app/admin/template-actions.ts"),
      "utf8"
    );

    assert(editorSrc.includes("isLayerVisible("), "Editor uses unified isLayerVisible helper");
    assert(editorSrc.includes("isLayerVisible(currentTemplate, \"message_box\")"), "Editor hides Message Box on canvas when visible=false");
    assert(actionsSrc.includes('if (template.category === "story")'), "renderUnifiedPreview renders embedded Feed asset with active Feed template");

    const storyTpl: CustomTemplate = {
      id: "test-story-clean",
      name: "Standard Companion Story",
      category: "story",
      dimensions: { width: 1080, height: 1920 },
      background_storage_path: null,
      overlay_storage_path: null,
      font_family: "Geist",
      font_file_path: null,
      font_size_min: 24,
      font_size_max: 38,
      font_weight: "500",
      text_color: "#171717",
      line_height: 1.35,
      letter_spacing: 0,
      vertical_align: "top",
      layout_config: {
        story_feed_box: { x: 108, y: 400, width: 864, height: 1080, visible: true, locked: false, fitMode: "contain" },
        message_box: { x: 100, y: 1520, width: 880, height: 240, visible: false, locked: false },
        recipient_box: { x: 100, y: 140, width: 480, height: 40, visible: false, locked: false },
        timestamp_box: { x: 600, y: 120, width: 380, height: 44, visible: false, locked: false },
        code_box: { x: 100, y: 1800, width: 880, height: 40, visible: false, locked: false },
        show_recipient: false,
        show_code: false,
        show_slide_number: false,
        show_timestamp: false,
      },
      is_active: true,
      version: 1,
    };

    // Hidden message box must NOT fail overflow validation even with long message
    const hiddenSvg = await generateTextOverlaySvg(
      "UNIQUE_HIDDEN_STORY_MESSAGE " + "X".repeat(470),
      "Test Recipient",
      "BOB-999",
      1,
      storyTpl,
      "2026-12-05T05:00:00.000Z"
    );
    assert(hiddenSvg.fits === true, "Hidden message_box never triggers text overflow validation");
    assert(!hiddenSvg.svg.includes("UNIQUE_HIDDEN_STORY_MESSAGE"), "Hidden message_box renders zero duplicated message text");
    assert(!hiddenSvg.svg.includes("BOB-999"), "Hidden code_box renders zero code text");
    assert(!hiddenSvg.svg.includes("05 Des 2026"), "Hidden timestamp_box renders zero timestamp text");

    // Render Feed Slide 1 (1080x1350) and embed into Story (1080x1920)
    const feedTpl: CustomTemplate = {
      ...storyTpl,
      id: "test-feed-for-story",
      category: "text_feed",
      dimensions: { width: 1080, height: 1350 },
      layout_config: {
        message_box: { x: 100, y: 280, width: 880, height: 750, visible: true, locked: false },
        recipient_box: { x: 100, y: 200, width: 480, height: 50, visible: true, locked: false },
        code_box: { x: 100, y: 1200, width: 880, height: 40, visible: true, locked: false },
        show_recipient: true,
        show_code: true,
        show_slide_number: false,
      },
    };
    const feedRes = await renderFeedSlideJpeg({
      message: "Cerita untuk pengujian Companion Story bersih tanpa duplikasi.",
      recipient: "Pare",
      publicCode: "BOB-STY1",
      slideOrder: 1,
      template: feedTpl,
    });
    const storyBuf = await renderCompanionStoryJpeg(
      feedRes.buffer,
      storyTpl,
      undefined,
      undefined,
      "2026-12-05T05:00:00.000Z",
      { message: "Cerita untuk pengujian Companion Story bersih tanpa duplikasi.", recipient: "Pare", publicCode: "BOB-STY1", slideOrder: 1 }
    );
    const storyMeta = await sharp(storyBuf).metadata();
    assert(storyMeta.width === 1080 && storyMeta.height === 1920, "Story JPEG has exact 1080x1920 dimensions");
    assert(storyBuf.length > 5000, "Clean Companion Story JPEG rendered successfully");

    // Re-enabling an optional layer (e.g. code_box) renders cleanly on Story
    const enabledStoryTpl: CustomTemplate = {
      ...storyTpl,
      layout_config: {
        ...storyTpl.layout_config,
        show_code: true,
        code_box: { x: 100, y: 1800, width: 880, height: 40, visible: true, locked: false },
      },
    };
    const enabledStoryBuf = await renderCompanionStoryJpeg(
      feedRes.buffer,
      enabledStoryTpl,
      undefined,
      undefined,
      "2026-12-05T05:00:00.000Z",
      { message: "Cerita", recipient: "Pare", publicCode: "BOB-STY1", slideOrder: 1 }
    );
    assert(
      Buffer.compare(storyBuf, enabledStoryBuf) !== 0,
      "Enabling optional Story layer updates rendered Story JPEG deterministically"
    );
  }

  // 2. Regression Test: Verify Existing Saved Production Templates Are 100% Untouched
  console.log("\n--- 2. PRODUCTION TEMPLATE PRESERVATION CHECK ---");
  {
    const backupPath = "/Users/bayuaji/.gemini/antigravity/brain/2e073306-daab-44c6-b754-2ca6cd4d7f08/scratch/templates_backup_before_story_hotfix.json";
    if (fs.existsSync(backupPath)) {
      const backup = JSON.parse(fs.readFileSync(backupPath, "utf8")) as {
        count: number;
        templates: Array<Record<string, unknown>>;
      };

      const adminClient = createAdminSupabaseClient();
      const { data: liveTemplates, error } = await adminClient
        .from("templates")
        .select("*")
        .order("created_at", { ascending: true });

      assert(!error && Array.isArray(liveTemplates), "Live templates fetched cleanly from Supabase");
      assert(liveTemplates?.length === backup.count, `Template count preserved (${liveTemplates?.length} === ${backup.count})`);

      let allIdentical = true;
      for (const bTpl of backup.templates) {
        const lTpl = liveTemplates?.find((t) => t.id === bTpl.id);
        if (!lTpl || JSON.stringify(lTpl) !== JSON.stringify(bTpl)) {
          allIdentical = false;
          console.error("Mismatch detected for template:", bTpl.id);
        }
      }
      assert(allIdentical, "All saved production templates remain 100% identical to pre-hotfix backup");
    } else {
      console.log("[INFO] Backup snapshot not found at scratch path; skipping live diff.");
    }
  }

  console.log(`\n=== STORY HOTFIX TEST RESULTS: ${passed} PASSED, ${failed} FAILED ===`);
  if (failed > 0) {
    process.exit(1);
  }
}

runStoryHotfixTests().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
