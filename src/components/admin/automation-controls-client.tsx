"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Cpu,
  Play,
  RotateCw,
  HardDrive,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Layers,
  ShieldCheck,
  PauseCircle,
  Activity,
} from "lucide-react";
import {
  AutomationDashboardData,
  updateAutomationSettingsAction,
  runWorkerDiagnosticsAction,
  triggerTokenRefreshCheckAction,
  triggerStorageMaintenanceAction,
  triggerModerationBatchAction,
} from "@/app/admin/automation-actions";

interface Props {
  initialData: AutomationDashboardData;
}

export function AutomationControlsClient({ initialData }: Props) {
  const [data, setData] = useState<AutomationDashboardData>(initialData);
  const [isUpdating, setIsUpdating] = useState(false);
  const [runningAction, setRunningAction] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<{ type: "success" | "error" | "info"; text: string } | null>(null);

  const handleToggleMaster = async (enabled: boolean) => {
    setIsUpdating(true);
    setActionMessage(null);
    try {
      const res = await updateAutomationSettingsAction({
        masterAutomationEnabled: enabled,
        moderationMode: data.moderationMode,
        catchupWindowMinutes: data.catchupWindowMinutes,
      });
      if (res.error) {
        setActionMessage({ type: "error", text: "Gagal disimpan. Coba lagi." });
      } else {
        setData((prev) => ({ ...prev, masterAutomationEnabled: enabled }));
        setActionMessage({
          type: "success",
          text: enabled ? "Tayang otomatis dinyalakan." : "Tayang otomatis dihentikan sementara.",
        });
      }
    } catch {
      setActionMessage({ type: "error", text: "Gagal diproses. Coba lagi." });
    } finally {
      setIsUpdating(false);
    }
  };

  const handleChangeMode = async (mode: "manual" | "ai_assisted" | "smart_auto") => {
    setIsUpdating(true);
    setActionMessage(null);
    try {
      const res = await updateAutomationSettingsAction({
        masterAutomationEnabled: data.masterAutomationEnabled,
        moderationMode: mode,
        catchupWindowMinutes: data.catchupWindowMinutes,
      });
      if (res.error) {
        setActionMessage({ type: "error", text: "Gagal disimpan. Coba lagi." });
      } else {
        setData((prev) => ({ ...prev, moderationMode: mode }));
        setActionMessage({ type: "success", text: "Cara pengecekan fess sudah diganti." });
      }
    } catch {
      setActionMessage({ type: "error", text: "Gagal diproses. Coba lagi." });
    } finally {
      setIsUpdating(false);
    }
  };

  const handleRunDiagnostic = async () => {
    setRunningAction("diagnostic");
    setActionMessage(null);
    try {
      const res = await runWorkerDiagnosticsAction();
      setActionMessage({
        type: "info",
        text: res.status === "error" ? "Ada masalah di sistem otomatis." : "Sistem otomatis berjalan normal.",
      });
    } catch {
      setActionMessage({ type: "error", text: "Gagal diproses. Coba lagi." });
    } finally {
      setRunningAction(null);
    }
  };

  const handleRunTokens = async () => {
    setRunningAction("tokens");
    setActionMessage(null);
    try {
      const res = await triggerTokenRefreshCheckAction();
      setActionMessage({
        type: "info",
        text: res.threads.daysRemaining != null
          ? `Izin Threads masih berlaku ${res.threads.daysRemaining} hari.${res.refreshedThreads ? " Baru saja diperpanjang." : ""}`
          : "Masa berlaku izin Threads belum diketahui.",
      });
    } catch {
      setActionMessage({ type: "error", text: "Gagal diproses. Coba lagi." });
    } finally {
      setRunningAction(null);
    }
  };

  const handleRunStorage = async () => {
    setRunningAction("storage");
    setActionMessage(null);
    try {
      const res = await triggerStorageMaintenanceAction();
      setActionMessage({
        type: "info",
        text: `Penyimpanan terpakai ${res.usedPercentage}%. ${res.cleanedFilesCount} file lama dihapus.`,
      });
    } catch {
      setActionMessage({ type: "error", text: "Gagal diproses. Coba lagi." });
    } finally {
      setRunningAction(null);
    }
  };

  const handleRunModeration = async () => {
    setRunningAction("moderation");
    setActionMessage(null);
    try {
      const res = await triggerModerationBatchAction(5);
      setActionMessage({
        type: "info",
        text: `${res.processed} fess dicek: ${res.approved} lolos, ${res.needsReview} perlu ditinjau, ${res.rejected} disarankan ditolak.`,
      });
    } catch {
      setActionMessage({ type: "error", text: "Gagal diproses. Coba lagi." });
    } finally {
      setRunningAction(null);
    }
  };

  return (
    <div className="glass-panel-strong rounded-3xl p-5 space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-white/60">
        <div className="flex items-center gap-2">
          <Cpu className="w-5 h-5 text-[#2563EB]" />
          <div>
            <h2 className="text-sm font-semibold text-[#182637]">
              Tayang Otomatis
            </h2>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium ${
              data.masterAutomationEnabled
                ? "bg-[#ECFDF5] text-[#065F46] border border-[#A7F3D0]"
                : "bg-[#F3F4F6] text-[#4B5563] border border-white/75"
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                data.masterAutomationEnabled ? "bg-[#10B981] animate-pulse" : "bg-[#9CA3AF]"
              }`}
            />
            {data.masterAutomationEnabled ? "Menyala" : "Berhenti"}
          </span>
        </div>
      </div>

      {actionMessage && (
        <div
          className={`p-3 rounded-lg text-xs flex items-start gap-2 ${
            actionMessage.type === "success"
              ? "bg-[#ECFDF5] text-[#065F46] border border-[#A7F3D0]"
              : actionMessage.type === "error"
              ? "bg-[#FEF2F2] text-[#991B1B] border border-[#FECACA]"
              : "bg-[#EFF6FF] text-[#1E40AF] border border-[#BFDBFE]"
          }`}
        >
          {actionMessage.type === "success" && <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />}
          {actionMessage.type === "error" && <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />}
          {actionMessage.type === "info" && <Activity className="w-4 h-4 shrink-0 mt-0.5" />}
          <p>{actionMessage.text}</p>
        </div>
      )}

      {/* Grid: Health Telemetry & Controls */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="p-3 bg-[#F9FAFB] border border-white/75 rounded-lg space-y-1">
          <div className="flex items-center justify-between text-[#52667D]">
            <span>Jadwal berikutnya</span>
            <Clock className="w-3.5 h-3.5 text-[#2563EB]" />
          </div>
          <p className="text-sm font-semibold text-[#182637]">{data.nextSlotTime}</p>
          <p className="text-[11px] text-[#52667D]">
            {data.isPublicationWindow ? (
              <span className="text-[#059669] font-medium">Sedang jam tayang ({data.activeSlotTime} WIB)</span>
            ) : (
              "Belum jam tayang"
            )}
          </p>
        </div>

        <div className="p-3 bg-[#F9FAFB] border border-white/75 rounded-lg space-y-1">
          <div className="flex items-center justify-between text-[#52667D]">
            <span>Terakhir berjalan</span>
            <Activity className="w-3.5 h-3.5 text-[#2563EB]" />
          </div>
          <p className="text-sm font-semibold text-[#182637]">
            {data.lastWorkerRunAt ? new Date(data.lastWorkerRunAt).toLocaleTimeString("id-ID") : "Belum pernah"}
          </p>
          <p className="text-[11px] text-[#52667D]">{data.lastWorkerStatus === "error" || data.lastWorkerStatus === "failed" ? "Ada masalah" : "Normal"}</p>
        </div>

        <div className="p-3 bg-[#F9FAFB] border border-white/75 rounded-lg space-y-1">
          <div className="flex items-center justify-between text-[#52667D]">
            <span>Siap tayang</span>
            <Layers className="w-3.5 h-3.5 text-[#2563EB]" />
          </div>
          <p className="text-sm font-semibold text-[#182637]">{data.approvedQueueCount} fess</p>
          <p className="text-[11px] text-[#52667D]">
            {data.retryDeliveriesCount > 0 ? (
              <span className="text-[#D97706]">{data.retryDeliveriesCount} akan dicoba lagi</span>
            ) : (
              "Tidak ada yang gagal"
            )}
          </p>
        </div>

        <div className="p-3 bg-[#F9FAFB] border border-white/75 rounded-lg space-y-1">
          <div className="flex items-center justify-between text-[#52667D]">
            <span>Izin Threads</span>
            <RotateCw className="w-3.5 h-3.5 text-[#2563EB]" />
          </div>
          <p className="text-sm font-semibold text-[#182637]">
            {data.threadsTokenDaysLeft !== undefined ? `${data.threadsTokenDaysLeft} hari lagi` : "Aktif"}
          </p>
          <p className="text-[11px] text-[#52667D]">Diperpanjang otomatis</p>
        </div>
      </div>

      {/* Settings Form & Mode Selector */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-white/60 text-xs">
        <div>
          <label className="block font-medium text-[#182637] mb-1">
            Tayang otomatis
          </label>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant={data.masterAutomationEnabled ? "destructive" : "primary"}
              size="sm"
              disabled={isUpdating}
              onClick={() => handleToggleMaster(!data.masterAutomationEnabled)}
              className="text-xs h-8"
            >
              {data.masterAutomationEnabled ? (
                <>
                  <PauseCircle className="w-3.5 h-3.5 mr-1" /> Hentikan
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5 mr-1" /> Nyalakan
                </>
              )}
            </Button>
            <span className="text-[11px] text-[#52667D]">
              Kalau dihentikan, tidak ada fess yang tayang sendiri.
            </span>
          </div>
        </div>

        <div>
          <label className="block font-medium text-[#182637] mb-1">
            Cara mengecek fess
          </label>
          <select
            value={data.moderationMode}
            disabled={isUpdating}
            onChange={(e) => handleChangeMode(e.target.value as "manual" | "ai_assisted" | "smart_auto")}
            className="w-full h-8 px-2.5 text-xs bg-white/75 border border-white/85 rounded-2xl text-[#182637] focus:ring-1 focus:ring-[#2563EB]"
          >
            <option value="manual">Semua kamu cek sendiri</option>
            <option value="ai_assisted">Dibantu saran, kamu yang menyetujui</option>
            <option value="smart_auto">Otomatis, yang meragukan kamu cek</option>
          </select>
        </div>
      </div>

      {/* Action Buttons */}
      <div className="pt-2 border-t border-white/60">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={runningAction !== null}
            onClick={handleRunDiagnostic}
            className="text-xs h-8"
          >
            <ShieldCheck className="w-3.5 h-3.5 mr-1 text-[#2563EB]" />
            {runningAction === "diagnostic" ? "Memeriksa..." : "Periksa sistem"}
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={runningAction !== null}
            onClick={handleRunTokens}
            className="text-xs h-8"
          >
            <RotateCw className="w-3.5 h-3.5 mr-1 text-[#059669]" />
            {runningAction === "tokens" ? "Memeriksa..." : "Periksa izin akun"}
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={runningAction !== null}
            onClick={handleRunStorage}
            className="text-xs h-8"
          >
            <HardDrive className="w-3.5 h-3.5 mr-1 text-[#D97706]" />
            {runningAction === "storage" ? "Merapikan..." : "Rapikan penyimpanan"}
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={runningAction !== null}
            onClick={() => handleRunModeration()}
            className="text-xs h-8"
          >
            <Sparkles className="w-3.5 h-3.5 mr-1 text-[#9333EA]" />
            {runningAction === "moderation" ? "Mengecek..." : "Cek fess baru"}
          </Button>
        </div>
      </div>
    </div>
  );
}
