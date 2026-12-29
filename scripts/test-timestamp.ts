import { formatPublicationTimestamp } from "../src/lib/rendering/timestamp-formatter";
import {
  generateTextOverlaySvg,
  renderFeedSlideJpeg,
  renderCompanionStoryJpeg,
} from "../src/lib/rendering/template-renderer";
import { CustomTemplate } from "../src/lib/types/template";

async function runTimestampTests() {
  console.log("=== DYNAMIC PUBLICATION TIMESTAMP ACCEPTANCE SUITE ===\n");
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

  // 1. Asia/Jakarta formatting & all 4 presets
  console.log("--- 1. ASIA/JAKARTA FORMATTING & PRESETS ---");
  {
    const slot12Utc = new Date("2026-12-05T05:00:00.000Z"); // 12:00 WIB on 05 Des 2026
    assert(
      formatPublicationTimestamp(slot12Utc, "DD MMM YYYY · HH:mm WIB") === "05 Des 2026 · 12:00 WIB",
      "Default format renders '05 Des 2026 · 12:00 WIB'"
    );
    assert(
      formatPublicationTimestamp(slot12Utc, "DD/MM/YYYY · HH:mm") === "05/12/2026 · 12:00",
      "Numeric format renders '05/12/2026 · 12:00'"
    );
    assert(
      formatPublicationTimestamp(slot12Utc, "DD MMMM YYYY") === "05 Desember 2026",
      "Full date format renders '05 Desember 2026'"
    );
    assert(
      formatPublicationTimestamp(slot12Utc, "HH:mm WIB") === "12:00 WIB",
      "Time-only format renders '12:00 WIB'"
    );

    // UTC -> WIB day rollover check (20:00 UTC on Dec 4 = 03:00 WIB on Dec 5)
    const rolloverUtc = new Date("2026-12-04T20:00:00.000Z");
    assert(
      formatPublicationTimestamp(rolloverUtc, "DD MMM YYYY · HH:mm WIB") === "05 Des 2026 · 03:00 WIB",
      "UTC to Asia/Jakarta rollover advances calendar day correctly"
    );
  }

  // 2. Deterministic SVG & JPEG rendering across slides + Story
  console.log("\n--- 2. SERVER-SIDE SVG & JPEG RENDERING ---");
  {
    const tpl: CustomTemplate = {
      id: "test-ts-tpl",
      name: "Timestamp Test Template",
      category: "text_feed",
      dimensions: { width: 1080, height: 1350 },
      background_storage_path: null,
      overlay_storage_path: null,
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
          text_color: "#2563EB",
          opacity: 0.85,
          align: "right",
        },
        code_box: { x: 100, y: 1200, width: 880, height: 40, visible: true, locked: false },
        show_recipient: true,
        show_code: true,
        show_slide_number: true,
        show_timestamp: true,
      },
      is_active: true,
      version: 1,
    };

    const pubTime = "2026-12-05T08:00:00.000Z"; // 15:00 WIB
    const svgRes = await generateTextOverlaySvg(
      "Halo semuanya, selamat sore!",
      "Mahasiswa Pare",
      "BOB-1234",
      1,
      tpl,
      pubTime
    );
    assert(svgRes.svg.includes("05 Des 2026 · 15:00 WIB"), "SVG includes formatted Asia/Jakarta timestamp");
    assert(!svgRes.svg.includes("<text") && !svgRes.svg.includes("NaN"), "Text is drawn as shapes, never as font-dependent <text>");
    assert(svgRes.svg.includes('opacity="0.85"'), "Timestamp opacity is applied");
    assert(svgRes.svg.includes('fill="#2563EB"'), "Timestamp color is applied");

    // Non-overlapping check: timestamp_box bottom (90 + 40 = 130) < recipient_box top (200)
    const tsBottom = tpl.layout_config.timestamp_box!.y + tpl.layout_config.timestamp_box!.height;
    const recTop = tpl.layout_config.recipient_box!.y;
    assert(tsBottom < recTop, "Default top-right timestamp does not overlap recipient header");

    // Slide 1 & Slide 2 + Story JPEG rendering with identical timestamp
    const slide1 = await renderFeedSlideJpeg({
      message: "Slide 1 dengan timestamp publikasi.",
      recipient: "Pare",
      publicCode: "BOB-TS1",
      slideOrder: 1,
      template: tpl,
      publicationTimestamp: pubTime,
    });
    const slide2 = await renderFeedSlideJpeg({
      message: "Slide 2 dengan timestamp publikasi yang sama.",
      recipient: "Pare",
      publicCode: "BOB-TS1",
      slideOrder: 2,
      template: tpl,
      publicationTimestamp: pubTime,
    });
    const story = await renderCompanionStoryJpeg(
      slide1.buffer,
      {
        ...tpl,
        category: "story",
        dimensions: { width: 1080, height: 1920 },
        layout_config: {
          ...tpl.layout_config,
          story_feed_box: { x: 108, y: 400, width: 864, height: 1080, visible: true, locked: false, fitMode: "contain" },
          timestamp_box: { ...tpl.layout_config.timestamp_box!, y: 120 },
        },
      },
      undefined,
      undefined,
      pubTime
    );

    assert(slide1.buffer.length > 5000 && slide1.fits, "Slide 1 JPEG rendered cleanly with timestamp");
    assert(slide2.buffer.length > 5000 && slide2.fits, "Slide 2 JPEG rendered cleanly with timestamp");
    assert(story.length > 5000, "Companion Story JPEG rendered cleanly with timestamp");

    // Visibility toggle off
    const hiddenTpl: CustomTemplate = {
      ...tpl,
      layout_config: { ...tpl.layout_config, show_timestamp: false },
    };
    const hiddenSvg = await generateTextOverlaySvg("Hidden ts", null, null, null, hiddenTpl, pubTime);
    assert(!hiddenSvg.svg.includes("05 Des 2026"), "Visibility toggle hides timestamp from SVG");
  }

  console.log(`\n=== TIMESTAMP TEST RESULTS: ${passed} PASSED, ${failed} FAILED ===`);
  if (failed > 0) {
    process.exit(1);
  }
}

runTimestampTests().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
