import { getAppSettings, saveAppSettings, getSystemLogs, getAiQuotaStatus } from "@/app/admin/actions";
import { getAutomationStatusAction } from "@/app/admin/automation-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { normalizeModerationMode } from "@/lib/gemini/types";
import { Save, ShieldCheck, HardDrive, AlertCircle, Sparkles, Share2 } from "lucide-react";
import { InstagramIcon } from "@/components/ui/icons";
import { SystemLogsClient } from "@/components/admin/system-logs-client";
import { SocialIntegrationsClient } from "@/components/admin/social-integrations-client";
import { AutomationControlsClient } from "@/components/admin/automation-controls-client";
import { Suspense } from "react";
import { isGeminiConfigured, getGeminiModelName } from "@/lib/gemini/moderation-service";

async function SettingsContent() {
  const settings = await getAppSettings();
  const logsData = await getSystemLogs("all", 50);
  const aiQuota = await getAiQuotaStatus();
  const automationData = await getAutomationStatusAction();

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-white/60">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#182637]">
            Settings & Business Rules
          </h1>
          <p className="text-xs text-[#52667D] mt-0.5">
            Configure system thresholds, publication cadences, and storage policies.
          </p>
        </div>
        {!settings.isConfigured && (
          <span className="text-xs text-[#854D0E] bg-[#FEFCE8] px-2.5 py-1 rounded border border-[#FEF08A]">
            Service Unavailable
          </span>
        )}
      </div>

      {!settings.isConfigured && (
        <div className="p-3.5 bg-[#FEFCE8] border border-[#FEF08A] rounded-xl text-xs text-[#854D0E] flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 text-[#CA8A04] mt-0.5" />
          <p>
            Dedicated Supabase database is not configured in <code>.env.local</code>. Settings cannot be loaded or persisted until live credentials are provided.
          </p>
        </div>
      )}

      {/* Phase 08: Automation Controls & Health Component */}
      <AutomationControlsClient initialData={automationData} />

      <form
        action={async (formData: FormData) => {
          "use server";
          await saveAppSettings(formData);
        }}
        className="space-y-6"
      >
        {/* Submission & Gatekeeper Controls */}
        <div className="glass-panel-strong rounded-3xl p-5 space-y-4">
          <div className="flex items-center gap-2 pb-2 border-b border-white/60">
            <ShieldCheck className="w-4 h-4 text-[#2563EB]" />
            <h2 className="text-sm font-semibold text-[#182637]">
              Submission Gatekeeper Controls
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block font-medium text-[#182637] mb-1">
                Accept Anonymous Submissions
              </label>
              <select
                name="accept_submissions"
                defaultValue={settings.accept_submissions ? "true" : "false"}
                className="w-full h-11 sm:h-9 px-3 text-base sm:text-xs bg-white/90 border border-[#6482A0]/30 rounded-2xl text-[#182637] shadow-[inset_0_1px_2px_rgba(30,80,130,0.06)] focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15 focus:outline-none"
              >
                <option value="true">Enabled (Accepting incoming submissions)</option>
                <option value="false">Paused (Reject new submissions with friendly notice)</option>
              </select>
              <span className="text-[11px] text-[#52667D] mt-1 block">
                Emergency switch to pause all incoming public submissions.
              </span>
            </div>

            <div>
              <label className="block font-medium text-[#182637] mb-1">
                Max Message Character Length
              </label>
              <Input
                defaultValue={settings.max_message_length}
                disabled
                className="h-9 text-xs"
              />
              <span className="text-[11px] text-[#52667D] mt-1 block">
                Enforced server-side at 500 characters maximum.
              </span>
            </div>
          </div>
        </div>

        {/* Gemini AI Moderation Controls & Quota */}
        <div className="glass-panel-strong rounded-3xl p-5 space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-white/60">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#2563EB]" />
              <h2 className="text-sm font-semibold text-[#182637]">
                Gemini AI Moderation & Quota
              </h2>
            </div>
            <span
              className={`text-[10px] font-mono px-2 py-0.5 rounded border ${
                isGeminiConfigured()
                  ? "bg-[#F0FDF4] text-[#166534] border-[#BBF7D0]"
                  : "bg-[#FEF2F2] text-[#991B1B] border-[#FECACA]"
              }`}
            >
              {isGeminiConfigured() ? "Free Tier Connected" : "API Key Missing"}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs bg-white/60 p-3.5 rounded-2xl border border-white/80">
            <div>
              <span className="text-[10px] text-[#52667D] block uppercase tracking-wider font-mono">
                Model In Use
              </span>
              <span className="font-mono font-semibold text-[#182637]">
                {getGeminiModelName()}
              </span>
            </div>
            <div>
              <span className="text-[10px] text-[#52667D] block uppercase tracking-wider font-mono">
                Today AI Requests
              </span>
              <span className="font-semibold text-[#182637]">
                {aiQuota.requestsToday} / {aiQuota.dailyBudget} requests
              </span>
            </div>
            <div>
              <span className="text-[10px] text-[#52667D] block uppercase tracking-wider font-mono">
                Last AI Status
              </span>
              <span className="text-[#182637]">
                {aiQuota.lastError ? `Error: ${aiQuota.lastError.slice(0, 30)}` : "Operational"}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block font-medium text-[#182637] mb-1">
                Moderation Mode
              </label>
              <select
                name="moderation_mode"
                defaultValue={normalizeModerationMode(settings.moderation_mode)}
                className="w-full h-11 sm:h-9 px-3 text-base sm:text-xs bg-white/90 border border-[#6482A0]/30 rounded-2xl text-[#182637] shadow-[inset_0_1px_2px_rgba(30,80,130,0.06)] focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15 focus:outline-none"
              >
                <option value="ai_assisted">AI Assisted (Recommend decision, admin confirms)</option>
                <option value="smart_auto">Smart Auto (Auto-approve low-risk text; human review for doubts/media)</option>
                <option value="manual">Manual (Bypass AI, all to manual review)</option>
              </select>
              <span className="text-[11px] text-[#52667D] mt-1 block">
                Instagram auto-publish remains disabled regardless of AI mode.
              </span>
            </div>

            <div>
              <label className="block font-medium text-[#182637] mb-1">
                Internal Daily AI Request Budget
              </label>
              <Input
                name="daily_ai_request_budget"
                type="number"
                defaultValue={settings.daily_ai_request_budget || 50}
                min={1}
                max={500}
                className="h-9 text-xs"
              />
              <span className="text-[11px] text-[#52667D] mt-1 block">
                Safety ceiling preventing Free Tier quota spikes. Default: 50 requests/day.
              </span>
            </div>
          </div>
        </div>

        {/* Publishing Rules */}
        <div className="glass-panel-strong rounded-3xl p-5 space-y-4">
          <div className="flex items-center gap-2 pb-2 border-b border-white/60">
            <InstagramIcon className="w-4 h-4 text-[#2563EB]" />
            <h2 className="text-sm font-semibold text-[#182637]">
              Instagram Publishing Cadence
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block font-medium text-[#182637] mb-1">
                Instagram Auto-Publishing Automation
              </label>
              <select
                name="auto_publish_enabled"
                defaultValue={settings.auto_publish_enabled ? "true" : "false"}
                className="w-full h-11 sm:h-9 px-3 text-base sm:text-xs bg-white/90 border border-[#6482A0]/30 rounded-2xl text-[#182637] shadow-[inset_0_1px_2px_rgba(30,80,130,0.06)] focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15 focus:outline-none"
              >
                <option value="false">Disabled (Manual trigger only until Phase 04)</option>
                <option value="true">Enabled (Automated publish at scheduled slots)</option>
              </select>
              <span className="text-[11px] text-[#52667D] mt-1 block">
                Kept disabled by default per Phase 02 security requirements.
              </span>
            </div>

            <div>
              <label className="block font-medium text-[#182637] mb-1">
                Daily Scheduled Slots (Asia/Jakarta)
              </label>
              <Input
                defaultValue={settings.publish_times?.join(", ") ?? "12:00, 15:00, 19:00"}
                disabled
                className="h-9 text-xs"
              />
              <span className="text-[11px] text-[#52667D] mt-1 block">
                Fixed publication at 12:00 WIB, 15:00 WIB, and 19:00 WIB.
              </span>
            </div>

            <div>
              <label className="block font-medium text-[#182637] mb-1">
                Max Carousel Slides per Batch
              </label>
              <Input
                defaultValue={settings.max_carousel_slides}
                disabled
                className="h-9 text-xs"
              />
              <span className="text-[11px] text-[#52667D] mt-1 block">
                Maximum 5 messages per Feed carousel.
              </span>
            </div>

            <div>
              <label className="block font-medium text-[#182637] mb-1">
                Companion Story Automation
              </label>
              <div className="p-2.5 bg-white/60 border border-white/80 rounded-2xl flex items-center justify-between">
                <span>Auto-publish Story after Feed</span>
                <span className="font-semibold text-[#2563EB]">
                  {settings.auto_story_enabled ? "Enabled" : "Disabled"}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Storage Lifecycle Policies */}
        <div className="glass-panel-strong rounded-3xl p-5 space-y-4">
          <div className="flex items-center gap-2 pb-2 border-b border-white/60">
            <HardDrive className="w-4 h-4 text-[#2563EB]" />
            <h2 className="text-sm font-semibold text-[#182637]">
              Storage & FIFO Cleanup Targets
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block font-medium text-[#182637] mb-1">
                Capacity Threshold
              </label>
              <Input
                defaultValue={`${settings.storage_capacity_limit_percent}%`}
                disabled
                className="h-9 text-xs font-mono"
              />
              <span className="text-[11px] text-[#52667D] mt-1 block">
                FIFO cleanup triggers automatically when used storage reaches 95%.
              </span>
            </div>

            <div>
              <label className="block font-medium text-[#182637] mb-1">
                FIFO Cleanup Target
              </label>
              <Input
                defaultValue={`${settings.storage_cleanup_target_percent}%`}
                disabled
                className="h-9 text-xs font-mono"
              />
              <span className="text-[11px] text-[#52667D] mt-1 block">
                Oldest published media purged down to 85% capacity. Never deletes pending jobs.
              </span>
            </div>
          </div>
        </div>

        <div className="flex justify-end">
          <Button type="submit" variant="primary" size="md">
            <Save className="w-3.5 h-3.5 mr-1.5" />
            Save Settings
          </Button>
        </div>
      </form>

      {/* Social Integrations & Platform Health */}
      <div className="space-y-4 pt-4 border-t border-white/60">
        <div className="flex items-center gap-2">
          <Share2 className="w-4 h-4 text-[#2563EB]" />
          <h2 className="text-base font-semibold text-[#182637]">
            Social Integrations & Publishing Channels
          </h2>
        </div>
        <p className="text-xs text-[#52667D]">
          Live connection statuses, token verification, and channel preferences for Instagram (@kampunginggrisfess) and Threads (@kampunginggrisfess).
        </p>

        <SocialIntegrationsClient initialSettings={settings} />
      </div>

      {/* Embedded System Audit Logs */}
      <SystemLogsClient initialLogs={logsData.logs} />
    </div>
  );
}

export default function AdminSettingsPage() {
  return (
    <Suspense
      fallback={
        <div className="p-8 text-center text-sm text-[#52667D]">
          Loading settings...
        </div>
      }
    >
      <SettingsContent />
    </Suspense>
  );
}
