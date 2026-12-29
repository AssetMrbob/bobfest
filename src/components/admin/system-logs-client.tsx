"use client";

import * as React from "react";
import { formatDateTime } from "@/lib/utils";
import { statusLabel } from "@/lib/status-labels";
import { FileText } from "lucide-react";
import { Json } from "@/lib/supabase/types";

interface SystemLogEntry {
  id: string;
  event_type: string;
  severity: string;
  metadata: Json;
  created_at: string;
}

const LEVEL_LABEL = { all: "Semua", info: "Biasa", warning: "Perlu perhatian", error: "Gagal" } as const;

function describeLog(log: SystemLogEntry): { title: string; detail?: string } {
  const meta =
    typeof log.metadata === "object" && log.metadata !== null && !Array.isArray(log.metadata)
      ? (log.metadata as Record<string, Json | undefined>)
      : {};

  switch (log.event_type) {
    case "submission_created":
      return { title: "Fess baru masuk", detail: meta.public_code ? String(meta.public_code) : undefined };
    case "AI_MODERATION_REQUEST": {
      if (meta.reserved === true) return { title: "Fess sedang dicek" };
      if (meta.success !== true) return { title: "Fess dicek otomatis", detail: "Gagal, perlu dicek sendiri" };
      const result: Record<string, string> = {
        approved: "Hasilnya aman",
        needs_review: "Hasilnya meragukan",
        rejected: "Disarankan ditolak",
      };
      return { title: "Fess dicek otomatis", detail: result[String(meta.decision)] };
    }
    case "AI_MODERATION_BUDGET_EXHAUSTED":
      return { title: "Jatah cek hari ini habis", detail: "Fess berikutnya perlu dicek sendiri" };
    case "REVIEW_EMAIL_SENT":
      return { title: "Email notifikasi terkirim", detail: meta.count ? `${meta.count} fess perlu ditinjau` : undefined };
    case "REVIEW_EMAIL_FAILED":
      return { title: "Email notifikasi gagal", detail: "Coba kirim email percobaan di atas" };
    case "bulk_moderation":
      return {
        title: "Beberapa fess diubah sekaligus",
        detail: meta.count ? `${meta.count} fess jadi ${statusLabel(String(meta.new_status)).toLowerCase()}` : undefined,
      };
    case "fess_republished":
      return {
        title: meta.success === true ? "Fess diunggah ulang" : "Unggah ulang gagal",
        detail: meta.public_code ? String(meta.public_code) : undefined,
      };
    case "prelaunch_test_cleanup":
      return { title: "Data percobaan dibersihkan" };
    case "maintenance_job_cleanup":
      return { title: "Sistem dirapikan" };
    default:
      return { title: log.severity === "error" ? "Ada proses yang gagal" : "Aktivitas sistem" };
  }
}

interface SystemLogsClientProps {
  initialLogs: SystemLogEntry[];
}

export function SystemLogsClient({ initialLogs }: SystemLogsClientProps) {
  const [logs] = React.useState<SystemLogEntry[]>(initialLogs);
  const [filter, setFilter] = React.useState<string>("all");

  const filtered = logs.filter((l) => {
    if (filter === "all") return true;
    return l.event_type?.toLowerCase().includes(filter.toLowerCase()) || l.severity === filter;
  });

  return (
    <div className="glass-panel-strong rounded-3xl p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-white/60">
        <div>
          <h2 className="text-sm font-semibold text-[#182637] flex items-center gap-2">
            <FileText className="w-4 h-4 text-[#2563EB]" />
            <span>Riwayat Aktivitas</span>
          </h2>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
          {(["all", "info", "warning", "error"] as const).map((sev) => (
            <button
              key={sev}
              onClick={() => setFilter(sev)}
              className={`px-2.5 py-1 text-xs rounded-lg font-medium transition-colors ${
                filter === sev ? "bg-[#2563EB] text-white" : "bg-[#FAFAFA] text-[#52667D] border border-white/75"
              }`}
            >
              {LEVEL_LABEL[sev]}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <p className="text-xs text-[#52667D] text-center py-6">
          Belum ada aktivitas
        </p>
      ) : (
        <div className="space-y-2 max-h-96 overflow-y-auto">
          {filtered.map((log) => (
            <div
              key={log.id}
              className="p-3 bg-white/60 border border-white/80 rounded-2xl text-xs space-y-1"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#182637]">
                  {describeLog(log).title}
                </span>
                <span className="text-[10px] text-[#52667D]">
                  {formatDateTime(log.created_at)}
                </span>
              </div>
              {describeLog(log).detail && (
                <div className="text-[#52667D] text-[11px]">{describeLog(log).detail}</div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
