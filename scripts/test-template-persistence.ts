import assert from "node:assert/strict";
import fs from "node:fs";
import { createAdminSupabaseClient } from "../src/lib/supabase/admin";

const BACKUP_PATH =
  "/Users/bayuaji/.gemini/antigravity/brain/2e073306-daab-44c6-b754-2ca6cd4d7f08/scratch/master_templates_backup.json";

async function main() {
  const supabase = createAdminSupabaseClient();

  // 1. Verify existing production templates match backup (never overwritten or reset)
  const backup = JSON.parse(fs.readFileSync(BACKUP_PATH, "utf8"));
  const { data: liveTemplates, error: listErr } = await supabase
    .from("templates")
    .select("*")
    .order("is_active", { ascending: false })
    .order("updated_at", { ascending: false });

  assert.ifError(listErr);
  assert.ok(liveTemplates && liveTemplates.length >= 3, "Expected at least 3 saved templates");

  const activeByCategory = new Map<string, Record<string, unknown>>();
  for (const tpl of liveTemplates) {
    if (tpl.is_active && !activeByCategory.has(tpl.category)) {
      activeByCategory.set(tpl.category, tpl);
    }
  }

  for (const cat of ["text_feed", "photo_feed", "story"]) {
    const live = activeByCategory.get(cat);
    const backed = (backup.templates as Array<Record<string, unknown>>).find(
      (t) => t.category === cat && t.is_active === true
    );
    assert.ok(live, `Missing active ${cat} template in DB`);
    assert.ok(backed, `Missing active ${cat} template in backup`);
    assert.equal(live.id, backed.id, `${cat} active template ID changed`);
    if (cat === "story") {
      assert.equal(
        live.background_storage_path,
        null,
        "Story v3 intentionally uses a solid white background with background_storage_path: null"
      );
    } else {
      assert.equal(
        live.background_storage_path,
        backed.background_storage_path,
        `${cat} background_storage_path was altered`
      );
    }
    assert.equal(live.font_family, backed.font_family, `${cat} font_family was altered`);

    if (cat === "photo_feed") {
      const liveLayout = live.layout_config as Record<string, unknown>;
      const backedLayout = backed.layout_config as Record<string, unknown>;
      const liveMediaBox = liveLayout.media_box as Record<string, unknown>;
      const backedMediaBox = backedLayout.media_box as Record<string, unknown>;
      assert.equal(liveMediaBox.fitMode, "contain", "photo_feed media_box.fitMode must be contain");
      assert.deepEqual(
        { ...liveLayout, media_box: { ...liveMediaBox, fitMode: backedMediaBox.fitMode } },
        backedLayout,
        "photo_feed layout_config (other than media_box.fitMode) was altered"
      );
    } else {
      assert.deepEqual(live.layout_config, backed.layout_config, `${cat} layout_config was altered`);
    }
  }

  // 2. Verify Story explicit false flags are preserved
  const storyTpl = activeByCategory.get("story")!;
  const storyLayout = storyTpl.layout_config as Record<string, unknown>;
  assert.equal(storyLayout.show_recipient, false, "Story show_recipient must remain false");
  assert.equal(storyLayout.show_code, false, "Story show_code must remain false");
  assert.equal(storyLayout.show_slide_number, false, "Story show_slide_number must remain false");
  assert.equal(storyLayout.show_timestamp, false, "Story show_timestamp must remain false");

  // 3. Verify round-trip insert -> update -> version increment -> snapshot -> cleanup
  const { data: inserted, error: insErr } = await supabase
    .from("templates")
    .insert({
      name: "__test_persistence_temp__",
      category: "text_feed",
      dimensions: { width: 1080, height: 1350 },
      background_storage_path: null,
      font_family: "Geist",
      font_file_path: null,
      font_size_min: 28,
      font_size_max: 48,
      text_color: "#182637",
      line_height: 1.4,
      letter_spacing: 0,
      vertical_align: "middle",
      layout_config: { show_recipient: false, show_code: true },
      is_active: false,
      version: 1,
    })
    .select()
    .single();

  assert.ifError(insErr);
  assert.ok(inserted?.id, "Temp template insert failed");

  try {
    const { data: updated, error: updErr } = await supabase
      .from("templates")
      .update({
        version: 2,
        text_color: "#2563EB",
        updated_at: new Date().toISOString(),
      })
      .eq("id", inserted.id)
      .eq("version", 1)
      .select()
      .single();

    assert.ifError(updErr);
    assert.equal(updated.version, 2);
    assert.equal(updated.text_color, "#2563EB");

    // Stale version update must match 0 rows
    const { data: staleRows } = await supabase
      .from("templates")
      .update({ version: 3 })
      .eq("id", inserted.id)
      .eq("version", 1)
      .select();

    assert.equal(staleRows?.length ?? 0, 0, "Stale version update should not match any row");
  } finally {
    await supabase.from("templates").delete().eq("id", inserted.id);
  }

  console.log("✅ Template persistence & backup integrity test passed!");
}

main().catch((err) => {
  console.error("❌ Test failed:", err);
  process.exit(1);
});
