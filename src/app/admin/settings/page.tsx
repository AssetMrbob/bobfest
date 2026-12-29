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
import { ReviewEmailCard } from "@/components/admin/review-email-card";
import { isReviewEmailConfigured } from "@/lib/notifications/review-email";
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
            Pengaturan
          </h1>
        </div>
        {!settings.isConfigured && (
          <span className="text-xs text-[#854D0E] bg-[#FEFCE8] px-2.5 py-1 rounded border border-[#FEF08A]">
            Tidak tersedia
          </span>
        )}
      </div>

      {!settings.isConfigured && (
        <div className="p-3.5 bg-[#FEFCE8] border border-[#FEF08A] rounded-xl text-xs text-[#854D0E] flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 text-[#CA8A04] mt-0.5" />
          <p>
            Database belum tersambung, jadi pengaturan belum bisa dibuka atau disimpan.
          </p>
        </div>
      )}

      {/* Phase 08: Automation Controls & Health Component */}
      <AutomationControlsClient initialData={automationData} />

      <ReviewEmailCard connected={isReviewEmailConfigured()} />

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
              Penerimaan Fess
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block font-medium text-[#182637] mb-1">
                Terima fess baru
              </label>
              <select
                name="accept_submissions"
                defaultValue={settings.accept_submissions ? "true" : "false"}
                className="w-full h-11 sm:h-9 px-3 text-base sm:text-xs bg-white/90 border border-[#6482A0]/30 rounded-2xl text-[#182637] shadow-[inset_0_1px_2px_rgba(30,80,130,0.06)] focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15 focus:outline-none"
              >
                <option value="true">Dibuka</option>
                <option value="false">Ditutup sementara</option>
              </select>
              <span className="text-[11px] text-[#52667D] mt-1 block">
                Kalau ditutup, orang belum bisa mengirim fess.
              </span>
            </div>

            <div>
              <label className="block font-medium text-[#182637] mb-1">
                Panjang fess maksimal
              </label>
              <Input
                defaultValue={settings.max_message_length}
                disabled
                className="h-9 text-xs"
              />
              <span className="text-[11px] text-[#52667D] mt-1 block">
                Dihitung dalam huruf.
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
                Pengecekan Otomatis
              </h2>
            </div>
            <span
              className={`text-[10px] font-mono px-2 py-0.5 rounded border ${
                isGeminiConfigured()
                  ? "bg-[#F0FDF4] text-[#166534] border-[#BBF7D0]"
                  : "bg-[#FEF2F2] text-[#991B1B] border-[#FECACA]"
              }`}
            >
              {isGeminiConfigured() ? "Aktif" : "Belum tersambung"}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs bg-white/60 p-3.5 rounded-2xl border border-white/80">
            <div>
              <span className="text-[10px] text-[#52667D] block uppercase tracking-wider font-mono">
                Memakai
              </span>
              <span className="font-mono font-semibold text-[#182637]">
                {getGeminiModelName().startsWith("gemini") ? "Google Gemini" : getGeminiModelName()}
              </span>
            </div>
            <div>
              <span className="text-[10px] text-[#52667D] block uppercase tracking-wider font-mono">
                Dicek hari ini
              </span>
              <span className="font-semibold text-[#182637]">
                {aiQuota.requestsToday} dari {aiQuota.dailyBudget} fess
              </span>
            </div>
            <div>
              <span className="text-[10px] text-[#52667D] block uppercase tracking-wider font-mono">
                Kondisi
              </span>
              <span className="text-[#182637]">
                {aiQuota.lastError ? "Terakhir gagal" : "Normal"}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block font-medium text-[#182637] mb-1">
                Cara mengecek fess
              </label>
              <select
                name="moderation_mode"
                defaultValue={normalizeModerationMode(settings.moderation_mode)}
                className="w-full h-11 sm:h-9 px-3 text-base sm:text-xs bg-white/90 border border-[#6482A0]/30 rounded-2xl text-[#182637] shadow-[inset_0_1px_2px_rgba(30,80,130,0.06)] focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15 focus:outline-none"
              >
                <option value="ai_assisted">Dibantu saran, kamu yang menyetujui</option>
                <option value="smart_auto">Otomatis, yang meragukan kamu cek</option>
                <option value="manual">Semua kamu cek sendiri</option>
              </select>
            </div>

            <div>
              <label className="block font-medium text-[#182637] mb-1">
                Jatah cek per hari
              </label>
              <Input
                name="daily_ai_request_budget"
                type="number"
                defaultValue={50}
                disabled
                className="h-9 text-xs"
              />
              <span className="text-[11px] text-[#52667D] mt-1 block">
                Lewat dari ini, fess menunggu sampai besok atau kamu cek sendiri.
              </span>
            </div>
          </div>
        </div>

        {/* Publishing Rules */}
        <div className="glass-panel-strong rounded-3xl p-5 space-y-4">
          <div className="flex items-center gap-2 pb-2 border-b border-white/60">
            <InstagramIcon className="w-4 h-4 text-[#2563EB]" />
            <h2 className="text-sm font-semibold text-[#182637]">
              Jadwal Instagram
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block font-medium text-[#182637] mb-1">
                Tayang otomatis di Instagram
              </label>
              <select
                name="auto_publish_enabled"
                defaultValue={settings.auto_publish_enabled ? "true" : "false"}
                className="w-full h-11 sm:h-9 px-3 text-base sm:text-xs bg-white/90 border border-[#6482A0]/30 rounded-2xl text-[#182637] shadow-[inset_0_1px_2px_rgba(30,80,130,0.06)] focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15 focus:outline-none"
              >
                <option value="false">Mati</option>
                <option value="true">Nyala, sesuai jadwal</option>
              </select>
            </div>

            <div>
              <label className="block font-medium text-[#182637] mb-1">
                Jam tayang (WIB)
              </label>
              <Input
                defaultValue={settings.publish_times?.join(", ") ?? "12:00, 15:00, 19:00"}
                disabled
                className="h-9 text-xs"
              />
            </div>

            <div>
              <label className="block font-medium text-[#182637] mb-1">
                Slide maksimal per postingan
              </label>
              <Input
                defaultValue={settings.max_carousel_slides}
                disabled
                className="h-9 text-xs"
              />
            </div>

            <div>
              <label className="block font-medium text-[#182637] mb-1">
                Story otomatis
              </label>
              <div className="p-2.5 bg-white/60 border border-white/80 rounded-2xl flex items-center justify-between">
                <span>Story tayang setelah postingan</span>
                <span className="font-semibold text-[#2563EB]">
                  {settings.auto_story_enabled ? "Nyala" : "Mati"}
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
              Penyimpanan Foto
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block font-medium text-[#182637] mb-1">
                Mulai dibersihkan saat terisi
              </label>
              <Input
                defaultValue={`${settings.storage_capacity_limit_percent}%`}
                disabled
                className="h-9 text-xs font-mono"
              />
              <span className="text-[11px] text-[#52667D] mt-1 block">
                Foto paling lama dihapus lebih dulu.
              </span>
            </div>

            <div>
              <label className="block font-medium text-[#182637] mb-1">
                Dibersihkan sampai tersisa
              </label>
              <Input
                defaultValue={`${settings.storage_cleanup_target_percent}%`}
                disabled
                className="h-9 text-xs font-mono"
              />
              <span className="text-[11px] text-[#52667D] mt-1 block">
                Foto fess yang belum tayang tidak akan dihapus.
              </span>
            </div>
          </div>
        </div>

        <div className="flex justify-end">
          <Button type="submit" variant="primary" size="md">
            <Save className="w-3.5 h-3.5 mr-1.5" />
            Simpan pengaturan
          </Button>
        </div>
      </form>

      {/* Social Integrations & Platform Health */}
      <div className="space-y-4 pt-4 border-t border-white/60">
        <div className="flex items-center gap-2">
          <Share2 className="w-4 h-4 text-[#2563EB]" />
          <h2 className="text-base font-semibold text-[#182637]">
            Akun Instagram & Threads
          </h2>
        </div>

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
          Memuat pengaturan...
        </div>
      }
    >
      <SettingsContent />
    </Suspense>
  );
}
