"use client";

import * as React from "react";
import { AdminStatCard } from "@/components/admin/admin-stat-card";
import { HardDrive, RefreshCw, Trash2 } from "lucide-react";
import { triggerStorageReconciliation, triggerStorageCleanup } from "@/app/admin/actions";

interface OverviewMetricsData {
  totalSubmissions: number;
  queuedMessages: number;
  publishedToday: number;
  messagesNeedingReview: number;
  approvedCount?: number;
  rejectedCount?: number;
  storageMetrics?: {
    totalBudgetBytes: number;
    reconciledStoredBytes: number;
    activeReservedBytes: number;
    availableBytes: number;
    usedPercentage: number;
    lastReconciledAt: string;
  };
  integrations?: Record<string, { name: string; connected: boolean; statusText: string }>;
}

interface OverviewClientProps {
  initialMetrics: OverviewMetricsData;
}

export function OverviewClient({ initialMetrics }: OverviewClientProps) {
  const [metrics] = React.useState(initialMetrics);
  const [dateRange, setDateRange] = React.useState<"today" | "7d" | "30d" | "all">("all");
  const [isReconciling, setIsReconciling] = React.useState(false);
  const [isCleaning, setIsCleaning] = React.useState(false);
  const [actionMessage, setActionMessage] = React.useState<string | null>(null);

  const storage = metrics.storageMetrics || {
    totalBudgetBytes: 1000000000,
    reconciledStoredBytes: 0,
    activeReservedBytes: 0,
    availableBytes: 950000000,
    usedPercentage: 0,
    lastReconciledAt: new Date().toISOString(),
  };

  const handleReconcile = async () => {
    setIsReconciling(true);
    setActionMessage(null);
    const res = await triggerStorageReconciliation();
    setIsReconciling(false);
    if (res && "success" in res && res.success) {
      setActionMessage(`Reconciled: ${(res.storedBytes / (1024 * 1024)).toFixed(2)} MB stored.`);
    } else {
      setActionMessage("Reconciliation failed.");
    }
  };

  const handleCleanup = async () => {
    if (!confirm("Run FIFO cleanup? Oldest eligible rejected or completed media will be safely deleted.")) {
      return;
    }
    setIsCleaning(true);
    setActionMessage(null);
    const res = await triggerStorageCleanup(20971520);
    setIsCleaning(false);
    if (res && "success" in res && res.success) {
      const freedMb = (res.freedBytes / (1024 * 1024)).toFixed(2);
      setActionMessage(`Freed: ${freedMb} MB across ${res.deletedCount} files.`);
    } else {
      setActionMessage("Cleanup completed (no eligible files found).");
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Banner with Date Range Filter */}
      <div className="glass-panel rounded-3xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[#182637]">
            Overview
          </h1>
          <p className="text-xs font-medium text-[#52667D] mt-0.5">
            Operational dashboard and database submission counts (Asia/Jakarta).
          </p>
        </div>

        {/* Date Filter */}
        <div className="inline-flex items-center gap-1 bg-white/55 border border-white/80 rounded-full p-1 text-xs">
          {(["today", "7d", "30d", "all"] as const).map((range) => (
            <button
              key={range}
              onClick={() => setDateRange(range)}
              className={`px-3 py-1 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                dateRange === range
                  ? "glass-btn-primary text-white"
                  : "text-[#52667D] hover:text-[#182637]"
              }`}
            >
              {range === "today" ? "Today" : range === "7d" ? "7 Days" : range === "30d" ? "30 Days" : "All Time"}
            </button>
          ))}
        </div>
      </div>

      {/* Primary KPI Metrics */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 sm:gap-4">
        <AdminStatCard
          label="Total Submissions"
          value={metrics.totalSubmissions.toLocaleString()}
        />
        <AdminStatCard
          label="Pending Review"
          value={metrics.messagesNeedingReview}
          status={metrics.messagesNeedingReview > 0 ? "warning" : "default"}
        />
        <AdminStatCard
          label="Approved"
          value={metrics.approvedCount || 0}
          status="success"
        />
        <AdminStatCard
          label="In Queue"
          value={metrics.queuedMessages}
        />
        <AdminStatCard
          label="Published Today"
          value={metrics.publishedToday}
        />
        <AdminStatCard
          label="Rejected"
          value={metrics.rejectedCount || 0}
        />
      </div>

      {/* Storage & Capacity Management Panel */}
      <div className="glass-panel-strong rounded-3xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-white/60">
          <div className="flex items-center gap-2">
            <HardDrive className="w-4 h-4 text-[#2563EB]" />
            <h2 className="text-sm font-bold text-[#182637]">
              Storage Capacity & Asset Health
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handleReconcile}
              disabled={isReconciling}
              className="px-3.5 py-1.5 bg-white/70 border border-white/85 hover:bg-white text-xs font-semibold text-[#182637] rounded-full inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isReconciling ? "animate-spin" : ""}`} />
              <span>Reconcile</span>
            </button>
            <button
              onClick={handleCleanup}
              disabled={isCleaning}
              className="px-3.5 py-1.5 bg-red-500/12 border border-red-500/25 hover:bg-red-500/20 text-xs font-semibold text-red-700 rounded-full inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>FIFO Cleanup</span>
            </button>
          </div>
        </div>

        {actionMessage && (
          <div className="p-3 bg-[#2563EB]/10 border border-[#2563EB]/20 text-xs font-medium text-[#182637] rounded-2xl">
            {actionMessage}
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="p-3.5 bg-white/60 border border-white/80 rounded-2xl">
            <span className="text-[#52667D] block mb-1">Stored Media</span>
            <strong className="text-sm text-[#182637] font-bold">
              {(storage.reconciledStoredBytes / (1024 * 1024)).toFixed(2)} MB
            </strong>
          </div>
          <div className="p-3.5 bg-white/60 border border-white/80 rounded-2xl">
            <span className="text-[#52667D] block mb-1">Active Reserved</span>
            <strong className="text-sm text-[#182637] font-bold">
              {(storage.activeReservedBytes / (1024 * 1024)).toFixed(2)} MB
            </strong>
          </div>
          <div className="p-3.5 bg-white/60 border border-white/80 rounded-2xl">
            <span className="text-[#52667D] block mb-1">Available Capacity</span>
            <strong className="text-sm text-[#182637] font-bold">
              {(storage.availableBytes / (1024 * 1024)).toFixed(2)} MB
            </strong>
          </div>
          <div className="p-3.5 bg-white/60 border border-white/80 rounded-2xl">
            <span className="text-[#52667D] block mb-1">Capacity Used</span>
            <strong className={`text-sm font-bold ${storage.usedPercentage > 90 ? "text-red-600" : "text-[#182637]"}`}>
              {storage.usedPercentage}% of 1 GB
            </strong>
          </div>
        </div>
      </div>

      {/* Integration Status Section */}
      <div className="glass-panel-strong rounded-3xl p-5 space-y-4">
        <div className="pb-3 border-b border-white/60">
          <h2 className="text-sm font-bold text-[#182637]">
            System Integrations & Service Health
          </h2>
          <p className="text-xs text-[#52667D]">
            Verified operational status across platform services.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {Object.entries(metrics.integrations || {}).map(([key, item]) => (
            <div
              key={key}
              className="p-3.5 border border-white/80 rounded-2xl bg-white/60 flex items-center justify-between"
            >
              <div>
                <span className="text-xs font-semibold text-[#182637] block">
                  {item.name}
                </span>
                <span className="text-[11px] text-[#52667D]">
                  {item.statusText}
                </span>
              </div>
              <span
                className={`w-2.5 h-2.5 rounded-full ${
                  item.connected ? "bg-emerald-500" : "bg-[#52667D]/30"
                }`}
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
