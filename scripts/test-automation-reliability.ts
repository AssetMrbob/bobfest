import fs from "fs";
import path from "path";
import assert from "assert";

function read(relPath: string): string {
  return fs.readFileSync(path.resolve(relPath), "utf8");
}

function testCronTimeoutMigration() {
  const sql = read("supabase/migrations/20261208000010_fix_cron_http_timeout.sql");
  assert(sql.includes("timeout_milliseconds := 30000"), "Cron SQL must set explicit bounded timeout_milliseconds := 30000");
  assert(sql.includes("vault.decrypted_secrets"), "Cron SQL must preserve Supabase Vault secret lookup");
  assert(sql.includes("'dryRun', false"), "Cron SQL must preserve dryRun: false");
  assert(!sql.includes("cron.alter_job"), "Cron SQL must not disable or alter existing cron jobs");
  console.log("PASS: 1. Cron timeout handling");
}

function testStorageLockAndReporting() {
  const workerSrc = read("src/lib/publishing/background-worker.ts");
  const maintSrc = read("src/lib/publishing/storage-maintenance.ts");

  // background-worker.ts must NOT acquire lock:storage_maintenance itself
  assert(
    !workerSrc.includes('acquireLock("lock:storage_maintenance"'),
    "background-worker.ts must not double-acquire lock:storage_maintenance"
  );
  assert(
    maintSrc.includes('acquireLock("lock:storage_maintenance"'),
    "storage-maintenance.ts must be the single authoritative owner of lock:storage_maintenance"
  );
  assert(
    workerSrc.includes("maintReport.skippedDueToLock"),
    "background-worker.ts must check maintReport.skippedDueToLock"
  );
  assert(
    workerSrc.includes("summary.actionsTaken.storageMaintenanceRun = false"),
    "background-worker.ts must set storageMaintenanceRun = false when skipped/errored"
  );
  console.log("PASS: 2. Storage lock ownership & 5. Maintenance result reporting");
}

function testStorageLedgerId() {
  const files = [
    "src/lib/publishing/storage-maintenance.ts",
    "src/lib/storage/storage-manager.ts",
    "src/app/admin/automation-actions.ts",
    "src/app/api/admin/templates/upload-url/route.ts",
  ];
  for (const f of files) {
    const src = read(f);
    assert(src.includes('.eq("id", "global_storage")'), `${f} must query storage_capacity_ledger by id = "global_storage"`);
  }
  const maintSrc = read("src/lib/publishing/storage-maintenance.ts");
  assert(maintSrc.includes("if (usedPercent >= 85)"), "Cleanup target must only trigger FIFO cleanup when >= 85%");
  console.log("PASS: 3. Storage reconciliation & 4. Correct ledger ID (global_storage)");
}

function testAutoPublishSafetyGateAndEmergencyStop() {
  const workerSrc = read("src/lib/publishing/background-worker.ts");
  assert(
    workerSrc.includes("settings?.master_automation_enabled === true") &&
      workerSrc.includes("settings?.auto_publish_enabled === true") &&
      workerSrc.includes("isMasterAutomationEnabled && isAutoPublishEnabled"),
    "background-worker.ts must enforce BOTH master_automation_enabled === true AND auto_publish_enabled === true"
  );
  assert(
    workerSrc.includes("if (!isAutomationEnabled)") &&
      workerSrc.indexOf("if (!isAutomationEnabled)") < workerSrc.indexOf("options.forceRunSlot"),
    "Safety gate must run before options.forceRunSlot and block all scheduled/retry publishing"
  );
  console.log("PASS: 6. Auto Publish safety gate & 7. Emergency stop");
}

function testTokenHealthPersistence() {
  const tokenSrc = read("src/lib/publishing/token-maintenance.ts");
  assert(tokenSrc.includes("last_health_check_at"), "token-maintenance.ts must persist last_health_check_at");
  assert(tokenSrc.includes("sanitized_last_error"), "token-maintenance.ts must persist sanitized_last_error");
  assert(tokenSrc.includes("last_status: igPersistedStatus"), "token-maintenance.ts must persist Instagram last_status");
  assert(tokenSrc.includes("last_status: threadsPersistedStatus"), "token-maintenance.ts must persist Threads last_status");
  assert(!tokenSrc.includes("non-expiring long-lived page token"), "Must not assume IG token is permanently valid");
  console.log("PASS: 8. Token health persistence");
}

function testSmartAutoModerationBudget() {
  const modSrc = read("src/lib/gemini/moderation-worker.ts");
  const settingsPage = read("src/app/admin/settings/page.tsx");
  const actionsSrc = read("src/app/admin/actions.ts");

  assert(modSrc.includes("DEFAULT_DAILY_BUDGET = 50"), "Moderation worker must enforce DEFAULT_DAILY_BUDGET = 50");
  assert(modSrc.includes("lock:ai_budget_reservation"), "Moderation worker must use atomic distributed lock for budget reservation");
  assert(modSrc.includes("budget_exhausted_manual"), "Moderation worker must fail closed to manual review when budget is exhausted");
  assert(settingsPage.includes("defaultValue={50}") && settingsPage.includes("disabled"), "Admin UI must show fixed effective limit 50");
  assert(!actionsSrc.includes("daily_ai_request_budget: dailyBudget"), "saveAppSettings must not write non-existent daily_ai_request_budget column");
  console.log("PASS: 9. Smart Auto moderation budget & Admin UI alignment");
}

testCronTimeoutMigration();
testStorageLockAndReporting();
testStorageLedgerId();
testAutoPublishSafetyGateAndEmergencyStop();
testTokenHealthPersistence();
testSmartAutoModerationBudget();
console.log("\nALL 9 AUTOMATION RELIABILITY REGRESSION CHECKS PASSED.");
