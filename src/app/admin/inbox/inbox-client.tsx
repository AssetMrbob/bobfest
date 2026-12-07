"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { formatDateTime } from "@/lib/utils";
import { SubmissionStatus } from "@/lib/supabase/types";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Search, Filter, Check, X, Clock, AlertTriangle, Eye, HelpCircle, CheckSquare, Square, Sparkles, RefreshCw, ZoomIn } from "lucide-react";
import { moderateSubmission, bulkModerateSubmissions, getAdminMediaSignedUrl, retrySubmissionModeration, triggerModerationWorker } from "@/app/admin/actions";

interface AdminMediaAssetItem {
  id: string;
  slideId?: string;
  slideOrder: number;
  storagePath: string;
  mimeType: string;
  sizeBytes: number;
  status: string;
  signedUrl?: string;
}

interface AdminSubmissionItem {
  id: string;
  rawId?: string;
  recipient?: string;
  message: string;
  slides?: Array<{
    id: string;
    slideOrder: number;
    message: string;
  }>;
  status: SubmissionStatus;
  createdAt: string;
  moderationNotes?: string;
  mediaAssets?: AdminMediaAssetItem[];
  mediaAsset?: {
    id: string;
    storagePath: string;
    mimeType: string;
    sizeBytes: number;
    status: string;
  };
}

interface InboxClientProps {
  initialSubmissions: AdminSubmissionItem[];
  isConfigured: boolean;
}

function getDbId(item: AdminSubmissionItem): string {
  return item.rawId || item.id;
}

const STATUS_TOAST_MESSAGE: Record<string, string> = {
  approved: "Fess berhasil disetujui.",
  rejected: "Fess berhasil ditolak.",
  needs_review: "Fess ditandai perlu ditinjau.",
  queued: "Fess berhasil dimasukkan ke antrean.",
};

export function InboxClient({ initialSubmissions, isConfigured }: InboxClientProps) {
  const router = useRouter();
  const [submissions, setSubmissions] = React.useState<AdminSubmissionItem[]>(initialSubmissions);
  const [searchQuery, setSearchQuery] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<string>("all");
  const [selectedSubmission, setSelectedSubmission] = React.useState<AdminSubmissionItem | null>(null);
  const [moderationReason, setModerationReason] = React.useState("");
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [confirmRejectTarget, setConfirmRejectTarget] = React.useState<{
    dbId: string;
    displayCode: string;
  } | null>(null);
  const [activeMediaSignedUrl, setActiveMediaSignedUrl] = React.useState<string | null>(null);
  const [loadingMedia, setLoadingMedia] = React.useState(false);
  const [zoomedImage, setZoomedImage] = React.useState<{ url: string; label: string } | null>(null);
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(new Set());
  const [toast, setToast] = React.useState<{ type: "success" | "error"; message: string } | null>(null);

  const [prevInitial, setPrevInitial] = React.useState(initialSubmissions);
  if (prevInitial !== initialSubmissions) {
    setPrevInitial(initialSubmissions);
    setSubmissions(initialSubmissions);
  }

  const showToast = React.useCallback((type: "success" | "error", message: string) => {
    setToast({ type, message });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 4000);
  }, []);

  // Trigger signed preview fetch when an item is selected
  const handleSelectSubmission = (item: AdminSubmissionItem) => {
    setSelectedSubmission(item);
    if (item.mediaAsset?.storagePath) {
      setLoadingMedia(true);
      setActiveMediaSignedUrl(null);
      getAdminMediaSignedUrl(item.mediaAsset.storagePath).then((res) => {
        if (res.signedUrl) {
          setActiveMediaSignedUrl(res.signedUrl);
        }
        setLoadingMedia(false);
      });
    } else {
      setActiveMediaSignedUrl(null);
      setLoadingMedia(false);
    }
  };

  const handleCloseDetailModal = () => {
    setSelectedSubmission(null);
    setActiveMediaSignedUrl(null);
    setLoadingMedia(false);
  };

  // Filter logic
  const filteredSubmissions = submissions.filter((item) => {
    const matchesFilter =
      statusFilter === "all" ? true : item.status === statusFilter;
    const matchesQuery =
      item.message.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (item.recipient && item.recipient.toLowerCase().includes(searchQuery.toLowerCase())) ||
      item.id.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesFilter && matchesQuery;
  });

  const handleModerate = async (
    dbId: string,
    newStatus: SubmissionStatus,
    reason?: string
  ) => {
    setIsSubmitting(true);
    try {
      const result = await moderateSubmission(dbId, newStatus, reason);

      if (result && "error" in result && result.error) {
        showToast("error", result.error || "Gagal memperbarui status. Coba lagi.");
        return;
      }

      setSubmissions((prev) =>
        prev.map((item) =>
          getDbId(item) === dbId
            ? { ...item, status: newStatus, moderationNotes: reason || item.moderationNotes }
            : item
        )
      );

      if (selectedSubmission && getDbId(selectedSubmission) === dbId) {
        setSelectedSubmission((prev) =>
          prev ? { ...prev, status: newStatus, moderationNotes: reason || prev.moderationNotes } : null
        );
      }

      setConfirmRejectTarget(null);
      setModerationReason("");
      showToast("success", STATUS_TOAST_MESSAGE[newStatus] || "Status Fess berhasil diperbarui.");
      router.refresh();
    } catch {
      showToast("error", "Gagal memperbarui status. Coba lagi.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleBulkModerate = async (newStatus: SubmissionStatus) => {
    if (selectedIds.size === 0) return;
    const ids = Array.from(selectedIds);
    setIsSubmitting(true);
    try {
      const result = await bulkModerateSubmissions(ids, newStatus);
      if (!result.success && result.error) {
        showToast("error", result.error || "Gagal memperbarui status. Coba lagi.");
        return;
      }

      setSubmissions((prev) =>
        prev.map((item) =>
          selectedIds.has(getDbId(item)) ? { ...item, status: newStatus } : item
        )
      );
      setSelectedIds(new Set());
      showToast("success", `${ids.length} Fess berhasil diperbarui.`);
      router.refresh();
    } catch {
      showToast("error", "Gagal memperbarui status. Coba lagi.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const toggleSelect = (dbId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(dbId)) {
        next.delete(dbId);
      } else {
        next.add(dbId);
      }
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === filteredSubmissions.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredSubmissions.map((s) => getDbId(s))));
    }
  };

  const getModerationBadge = (moderationStatus?: string, status?: SubmissionStatus) => {
    const key = moderationStatus || "";
    const badgeMap: Record<string, { label: string; cls: string }> = {
      ai_approved: { label: "AI Approved", cls: "bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0]" },
      ai_needs_review: { label: "Needs Review", cls: "bg-[#FFF7ED] text-[#C2410C] border border-[#FED7AA]" },
      ai_rejected_recommended: { label: "AI Rejection Recommended", cls: "bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA]" },
      ai_rejected: { label: "AI Rejection Recommended", cls: "bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA]" },
      approved: { label: "Manually Approved", cls: "bg-[#F0FDF4] text-[#15803D] border border-[#BBF7D0]" },
      rejected: { label: "Rejected", cls: "bg-[#FEF2F2] text-[#991B1B] border border-[#FECACA]" },
      ai_error: { label: "AI Error", cls: "bg-[#FEF2F2] text-[#991B1B] border border-[#FECACA]" },
      budget_exhausted_manual: { label: "AI Budget Exhausted", cls: "bg-[#FEFCE8] text-[#A16207] border border-[#FEF08A]" },
      image_privacy_review: { label: "Image Privacy Review", cls: "bg-[#EEF2FF] text-[#4338CA] border border-[#C7D2FE]" },
      manual_review_queued: { label: "Needs Review", cls: "bg-[#FFF7ED] text-[#C2410C] border border-[#FED7AA]" },
    };

    const resolved = badgeMap[key] || (status === "needs_review" ? badgeMap.ai_needs_review : null);
    if (!resolved) return null;

    return (
      <span className={`inline-block mt-1 px-2 py-0.5 text-[10px] font-semibold rounded ${resolved.cls}`}>
        {resolved.label}
      </span>
    );
  };

  const getStatusBadge = (status: SubmissionStatus) => {
    const styles = {
      queued: "bg-[#EFF6FF] text-[#1D4ED8]",
      pending: "bg-[#FEFCE8] text-[#854D0E]",
      needs_review: "bg-[#FFF7ED] text-[#C2410C]",
      approved: "bg-[#F0FDF4] text-[#166534]",
      rejected: "bg-[#FEF2F2] text-[#991B1B]",
      publishing: "bg-[#F5F3FF] text-[#6D28D9]",
      published: "bg-[#FAFAFA] text-[#182637] border border-white/75",
      failed: "bg-[#FEF2F2] text-[#991B1B]",
    }[status] || "bg-[#FAFAFA] text-[#52667D]";

    return (
      <span className={`inline-block px-2 py-0.5 text-[11px] font-medium rounded capitalize ${styles}`}>
        {status.replace("_", " ")}
      </span>
    );
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Inline Toast Feedback */}
      {toast && (
        <div
          role="status"
          className={`p-3.5 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 ${
            toast.type === "success"
              ? "bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]"
              : "bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]"
          }`}
        >
          <span>{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="p-1 rounded hover:bg-black/5 cursor-pointer"
            aria-label="Close notification"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Configuration Status Notice */}
      {!isConfigured && (
        <div className="p-3.5 bg-[#FEFCE8] border border-[#FEF08A] rounded-xl text-xs text-[#854D0E] flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 text-[#CA8A04] mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold text-[#713F12]">
              Database Service Unavailable
            </p>
            <p>
              Dedicated BOBFESS Supabase database credentials are not configured in <code>.env.local</code>. No simulated or mock submissions are displayed.
            </p>
          </div>
        </div>
      )}

      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-4 pb-3 sm:pb-4 border-b border-white/60">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#182637]">
            Inbox
          </h1>
          <p className="text-xs text-[#52667D] mt-0.5">
            Review incoming submissions and assign them to the publishing queue.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={async () => {
              setIsSubmitting(true);
              try {
                const res = await triggerModerationWorker(10);
                if (res && "error" in res && res.error) {
                  showToast("error", res.error);
                } else {
                  showToast("success", "Moderasi AI selesai dijalankan.");
                  router.refresh();
                }
              } catch {
                showToast("error", "Gagal menjalankan moderasi AI.");
              } finally {
                setIsSubmitting(false);
              }
            }}
            disabled={isSubmitting}
            className="px-3 py-1.5 bg-[#EFF6FF] text-[#2563EB] hover:bg-[#DBEAFE] border border-[#BFDBFE] rounded-lg text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            title="Run Gemini Moderation Worker on unreviewed messages"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Run AI Moderation</span>
          </button>
          <div className="text-xs text-[#52667D]">
            Showing {filteredSubmissions.length} of {submissions.length} messages
          </div>
        </div>
      </div>

      {/* Filter and Search Bar (Mobile optimized scroll) */}
      <div className="space-y-2.5">
        <div className="relative w-full">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#52667D]" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by text, recipient, or code..."
            className="pl-9 h-11 sm:h-9 text-base sm:text-xs"
          />
        </div>

        {/* Status Filters Pills - Horizontal scroll with 44px tap height */}
        <div className="flex items-center justify-between gap-2 overflow-x-auto pb-1.5 -mx-4 px-4 sm:mx-0 sm:px-0 no-scrollbar">
          <div className="flex items-center gap-1.5">
            {(["all", "pending", "needs_review", "approved", "queued", "published", "rejected"] as const).map(
              (tab) => (
                <button
                  key={tab}
                  onClick={() => setStatusFilter(tab)}
                  className={`min-h-[38px] sm:min-h-[32px] px-3 py-1.5 text-xs rounded-lg font-medium capitalize transition-colors whitespace-nowrap cursor-pointer touch-manipulation ${
                    statusFilter === tab
                      ? "bg-[#2563EB] text-[#FFFFFF]"
                      : "bg-[#FAFAFA] text-[#52667D] hover:text-[#182637] border border-white/75"
                  }`}
                >
                  {tab.replace("_", " ")}
                </button>
              )
            )}
          </div>

          {filteredSubmissions.length > 0 && (
            <button
              onClick={toggleSelectAll}
              className="text-xs text-[#52667D] hover:text-[#182637] flex items-center gap-1.5 shrink-0 px-2.5 py-1.5 rounded-lg border border-white/75 bg-[#FFFFFF] min-h-[38px] sm:min-h-[32px] cursor-pointer"
            >
              {selectedIds.size > 0 && selectedIds.size === filteredSubmissions.length ? (
                <CheckSquare className="w-4 h-4 text-[#2563EB]" />
              ) : (
                <Square className="w-4 h-4 text-[#52667D]" />
              )}
              <span>{selectedIds.size > 0 ? `${selectedIds.size} selected` : "Select All"}</span>
            </button>
          )}
        </div>

        {/* Bulk Actions Banner */}
        {selectedIds.size > 0 && (
          <div className="p-3 bg-[#EFF6FF] border border-[#BFDBFE] rounded-xl flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#1E40AF]">
              {selectedIds.size} message{selectedIds.size > 1 ? "s" : ""} selected
            </span>
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => handleBulkModerate("approved")}
                disabled={isSubmitting}
                className="px-3 py-1.5 bg-[#16A34A] text-white rounded-lg text-xs font-medium hover:bg-[#15803D] disabled:opacity-50"
              >
                Approve All
              </button>
              <button
                onClick={() => handleBulkModerate("queued")}
                disabled={isSubmitting}
                className="px-3 py-1.5 bg-[#2563EB] text-white rounded-lg text-xs font-medium hover:bg-[#1D4ED8] disabled:opacity-50"
              >
                Queue All
              </button>
              <button
                onClick={() => handleBulkModerate("rejected")}
                disabled={isSubmitting}
                className="px-3 py-1.5 bg-[#DC2626] text-white rounded-lg text-xs font-medium hover:bg-[#B91C1C] disabled:opacity-50"
              >
                Reject All
              </button>
              <button
                onClick={() => setSelectedIds(new Set())}
                className="px-2.5 py-1.5 text-xs text-[#52667D] hover:text-[#182637]"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Empty State */}
      {filteredSubmissions.length === 0 ? (
        <div className="glass-panel-strong rounded-3xl p-8 sm:p-12 text-center">
          <Filter className="w-6 h-6 mx-auto text-[#A3A3A3] mb-2" />
          <h3 className="text-sm font-semibold text-[#182637]">
            {!isConfigured ? "Database Connection Required" : "No submissions found"}
          </h3>
          <p className="text-xs text-[#52667D] mt-1">
            {!isConfigured
              ? "Live submissions will be displayed here once dedicated Supabase credentials are configured in .env.local."
              : "Try adjusting your search terms or filter selection."}
          </p>
        </div>
      ) : (
        <>
          {/* MOBILE LIST VIEW (Under 768px): Card based, no horizontal table scroll, 44px touch targets */}
          <div className="block md:hidden space-y-3">
            {filteredSubmissions.map((sub) => {
              const dbId = getDbId(sub);
              return (
              <div
                key={dbId}
                className={`bg-[#FFFFFF] border rounded-xl p-4 space-y-3 transition-colors ${
                  selectedIds.has(dbId) ? "border-[#2563EB] ring-1 ring-[#2563EB]" : "border-white/75"
                }`}
              >
                {/* Card Top: Code + Status + Date */}
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => toggleSelect(dbId)}
                      className="p-1 -m-1 text-[#52667D] hover:text-[#182637] cursor-pointer"
                    >
                      {selectedIds.has(dbId) ? (
                        <CheckSquare className="w-4 h-4 text-[#2563EB]" />
                      ) : (
                        <Square className="w-4 h-4 text-[#A3A3A3]" />
                      )}
                    </button>
                    <span className="font-mono text-[11px] font-semibold text-[#182637]">
                      {sub.id}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {getStatusBadge(sub.status)}
                    <span className="text-[11px] text-[#52667D]">
                      {formatDateTime(sub.createdAt)}
                    </span>
                  </div>
                </div>

                {/* Full Message Body (No clipping or line-clamp) */}
                <div className="space-y-2">
                  {sub.slides && sub.slides.length > 1 ? (
                    sub.slides.map((sl) => (
                      <div key={sl.id} className="bg-white/65 border border-white/80 rounded-2xl p-3 space-y-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[#2563EB]">
                          Slide {sl.slideOrder}
                        </span>
                        <p className="text-sm text-[#182637] leading-relaxed whitespace-pre-wrap break-words">
                          {sl.message}
                        </p>
                      </div>
                    ))
                  ) : (
                    <p className="text-sm text-[#182637] leading-relaxed whitespace-pre-wrap break-words">
                      {sub.message}
                    </p>
                  )}
                </div>

                {/* Mobile Original Photo Preview (Uncropped + Zoomable) */}
                {sub.mediaAssets && sub.mediaAssets.length > 0 && (
                  <div className="grid grid-cols-1 gap-2.5 pt-1">
                    {sub.mediaAssets.map((asset) => (
                      <div
                        key={asset.id}
                        className="bg-white/70 border border-white/85 rounded-2xl p-2.5 space-y-2"
                      >
                        <div className="flex items-center justify-between text-[11px] font-semibold text-[#182637]">
                          <span className="px-2 py-0.5 rounded-full bg-[#2563EB]/10 text-[#2563EB]">
                            Foto Slide {asset.slideOrder}
                          </span>
                          <span className="text-[#52667D] font-normal">
                            {(asset.sizeBytes / 1024).toFixed(0)} KB
                          </span>
                        </div>
                        {asset.signedUrl ? (
                          <button
                            type="button"
                            onClick={() =>
                              setZoomedImage({
                                url: asset.signedUrl!,
                                label: `${sub.id} — Foto Slide ${asset.slideOrder}`,
                              })
                            }
                            className="relative group w-full bg-white/80 border border-[#6482A0]/20 rounded-xl p-1.5 flex items-center justify-center cursor-zoom-in"
                          >
                            <img
                              src={asset.signedUrl}
                              alt={`Foto Slide ${asset.slideOrder}`}
                              className="max-h-60 w-auto max-w-full object-contain rounded-lg"
                            />
                            <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 px-2 py-1 rounded-full bg-[#182637]/75 text-white text-[10px] font-medium opacity-90">
                              <ZoomIn className="w-3 h-3" />
                              Perbesar
                            </span>
                          </button>
                        ) : (
                          <p className="text-xs text-[#52667D]">Preview foto tidak tersedia.</p>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {sub.moderationNotes && (
                  <div className="p-2 bg-[#FEFCE8] border border-[#FEF08A] rounded text-[11px] text-[#854D0E]">
                    Note: {sub.moderationNotes}
                  </div>
                )}

                {/* Mobile Moderation Action Bar (Minimal taps, 44×44px touch targets) */}
                <div className="pt-2 border-t border-white/60 flex items-center justify-between gap-1">
                  <button
                    onClick={() => handleSelectSubmission(sub)}
                    className="min-h-[44px] px-3 inline-flex items-center gap-1.5 text-xs text-[#52667D] hover:text-[#182637] rounded-lg transition-colors cursor-pointer"
                  >
                    <Eye className="w-4 h-4" />
                    <span>View</span>
                  </button>

                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => handleModerate(dbId, "approved")}
                      disabled={sub.status === "approved" || isSubmitting}
                      className="w-11 h-11 inline-flex items-center justify-center text-[#16A34A] bg-[#F0FDF4] hover:bg-[#DCFCE7] rounded-lg disabled:opacity-30 cursor-pointer touch-manipulation"
                      title="Approve"
                      aria-label="Approve submission"
                    >
                      <Check className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => handleModerate(dbId, "needs_review")}
                      disabled={sub.status === "needs_review" || isSubmitting}
                      className="w-11 h-11 inline-flex items-center justify-center text-[#EA580C] bg-[#FFF7ED] hover:bg-[#FFEDD5] rounded-lg disabled:opacity-30 cursor-pointer touch-manipulation"
                      title="Mark Needs Review"
                      aria-label="Mark needs review"
                    >
                      <HelpCircle className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => handleModerate(dbId, "queued")}
                      disabled={sub.status === "queued" || isSubmitting}
                      className="w-11 h-11 inline-flex items-center justify-center text-[#2563EB] bg-[#EFF6FF] hover:bg-[#DBEAFE] rounded-lg disabled:opacity-30 cursor-pointer touch-manipulation"
                      title="Queue for publishing"
                      aria-label="Queue for publishing"
                    >
                      <Clock className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => setConfirmRejectTarget({ dbId, displayCode: sub.id })}
                      disabled={sub.status === "rejected" || isSubmitting}
                      className="w-11 h-11 inline-flex items-center justify-center text-[#DC2626] bg-[#FEF2F2] hover:bg-[#FEE2E2] rounded-lg disabled:opacity-30 cursor-pointer touch-manipulation"
                      title="Reject"
                      aria-label="Reject submission"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
              );
            })}
          </div>

          {/* DESKTOP TABLE VIEW (768px and up) */}
          <div className="hidden md:block glass-panel-strong rounded-3xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-white/75 border-b border-white/70 text-[#52667D] font-semibold">
                    <th className="py-3 px-3 w-10 text-center">
                      <button
                        onClick={toggleSelectAll}
                        className="cursor-pointer text-[#52667D] hover:text-[#182637]"
                      >
                        {selectedIds.size > 0 && selectedIds.size === filteredSubmissions.length ? (
                          <CheckSquare className="w-4 h-4 text-[#2563EB]" />
                        ) : (
                          <Square className="w-4 h-4 text-[#A3A3A3]" />
                        )}
                      </button>
                    </th>
                    <th className="py-3 px-3 w-28">Ref Code</th>
                    <th className="py-3 px-3 w-28">Status</th>
                    <th className="py-3 px-4">Message</th>
                    <th className="py-3 px-3 w-32">Date</th>
                    <th className="py-3 px-2 w-14 text-center">View</th>
                    <th className="py-3 px-2 w-16 text-center">Approve</th>
                    <th className="py-3 px-2 w-16 text-center">Review</th>
                    <th className="py-3 px-2 w-16 text-center">Queue</th>
                    <th className="py-3 px-2 w-16 text-center">Reject</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/60">
                  {filteredSubmissions.map((sub) => {
                    const dbId = getDbId(sub);
                    const hasPhotos = Boolean(sub.mediaAssets && sub.mediaAssets.length > 0);
                    return (
                    <React.Fragment key={dbId}>
                      <tr
                        className={`hover:bg-white/50 transition-colors align-top ${
                          selectedIds.has(dbId) ? "bg-[#2563EB]/5" : ""
                        }`}
                      >
                        <td className="py-3.5 px-3 text-center">
                          <button
                            onClick={() => toggleSelect(dbId)}
                            className="cursor-pointer text-[#52667D] hover:text-[#182637]"
                          >
                            {selectedIds.has(dbId) ? (
                              <CheckSquare className="w-4 h-4 text-[#2563EB]" />
                            ) : (
                              <Square className="w-4 h-4 text-[#A3A3A3]" />
                            )}
                          </button>
                        </td>
                        <td className="py-3.5 px-3 font-mono text-[11px] font-semibold text-[#52667D] whitespace-nowrap">
                          {sub.id}
                        </td>
                        <td className="py-3.5 px-3 whitespace-nowrap">
                          <div className="flex flex-col items-start">
                            {getStatusBadge(sub.status)}
                            {getModerationBadge((sub as { moderationStatus?: string }).moderationStatus, sub.status)}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-[#182637] min-w-[260px]">
                          {sub.slides && sub.slides.length > 1 ? (
                            <div className="space-y-2">
                              {sub.slides.map((sl) => (
                                <div key={sl.id} className="space-y-0.5">
                                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#2563EB]">
                                    Slide {sl.slideOrder}
                                  </span>
                                  <p className="text-xs text-[#182637] leading-relaxed whitespace-pre-wrap break-words">
                                    {sl.message}
                                  </p>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <p className="text-xs text-[#182637] leading-relaxed whitespace-pre-wrap break-words">
                              {sub.message}
                            </p>
                          )}
                          {sub.moderationNotes && (
                            <div className="mt-2 p-2 bg-[#FEFCE8]/90 border border-[#FEF08A] rounded-xl text-[11px] text-[#854D0E]">
                              Note: {sub.moderationNotes}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-3 text-[#52667D] whitespace-nowrap">
                          {formatDateTime(sub.createdAt)}
                        </td>
                        <td className="py-3.5 px-2 text-center">
                          <button
                            onClick={() => handleSelectSubmission(sub)}
                            className="p-2 text-[#52667D] hover:text-[#182637] hover:bg-white/80 rounded-xl cursor-pointer inline-flex items-center justify-center"
                            title="View Details"
                            aria-label="View Details"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                        </td>
                        <td className="py-3.5 px-2 text-center">
                          <button
                            onClick={() => handleModerate(dbId, "approved")}
                            disabled={sub.status === "approved" || isSubmitting}
                            className="p-2 text-[#16A34A] hover:bg-[#F0FDF4] rounded-xl disabled:opacity-30 cursor-pointer inline-flex items-center justify-center"
                            title="Approve"
                            aria-label="Approve"
                          >
                            <Check className="w-4 h-4" />
                          </button>
                        </td>
                        <td className="py-3.5 px-2 text-center">
                          <button
                            onClick={() => handleModerate(dbId, "needs_review")}
                            disabled={sub.status === "needs_review" || isSubmitting}
                            className="p-2 text-[#EA580C] hover:bg-[#FFF7ED] rounded-xl disabled:opacity-30 cursor-pointer inline-flex items-center justify-center"
                            title="Mark Needs Review"
                            aria-label="Needs Review"
                          >
                            <HelpCircle className="w-4 h-4" />
                          </button>
                        </td>
                        <td className="py-3.5 px-2 text-center">
                          <button
                            onClick={() => handleModerate(dbId, "queued")}
                            disabled={sub.status === "queued" || isSubmitting}
                            className="p-2 text-[#2563EB] hover:bg-[#EFF6FF] rounded-xl disabled:opacity-30 cursor-pointer inline-flex items-center justify-center"
                            title="Queue for publishing"
                            aria-label="Queue"
                          >
                            <Clock className="w-4 h-4" />
                          </button>
                        </td>
                        <td className="py-3.5 px-2 text-center">
                          <button
                            onClick={() => setConfirmRejectTarget({ dbId, displayCode: sub.id })}
                            disabled={sub.status === "rejected" || isSubmitting}
                            className="p-2 text-[#DC2626] hover:bg-[#FEF2F2] rounded-xl disabled:opacity-30 cursor-pointer inline-flex items-center justify-center"
                            title="Reject"
                            aria-label="Reject"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>

                      {/* Additional Photo Preview Row (Uncropped + Slide Labels + Zoomable) */}
                      {hasPhotos && (
                        <tr className="bg-white/40">
                          <td />
                          <td colSpan={9} className="px-4 py-3">
                            <div className="flex flex-wrap gap-3">
                              {sub.mediaAssets!.map((asset) => (
                                <div
                                  key={asset.id}
                                  className="bg-white/80 border border-[#6482A0]/25 rounded-2xl p-2.5 flex flex-col gap-2 max-w-xs"
                                >
                                  <div className="flex items-center justify-between gap-3 text-[11px]">
                                    <span className="font-semibold text-[#2563EB] bg-[#2563EB]/10 px-2 py-0.5 rounded-full">
                                      Foto Slide {asset.slideOrder}
                                    </span>
                                    <span className="text-[#52667D]">
                                      {(asset.sizeBytes / 1024).toFixed(0)} KB
                                    </span>
                                  </div>
                                  {asset.signedUrl ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setZoomedImage({
                                          url: asset.signedUrl!,
                                          label: `${sub.id} — Foto Slide ${asset.slideOrder}`,
                                        })
                                      }
                                      className="relative group bg-[#F8FAFC] border border-[#6482A0]/20 rounded-xl p-1.5 flex items-center justify-center cursor-zoom-in"
                                    >
                                      <img
                                        src={asset.signedUrl}
                                        alt={`Foto Slide ${asset.slideOrder}`}
                                        className="max-h-48 w-auto max-w-full object-contain rounded-lg"
                                      />
                                      <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#182637]/80 text-white text-[10px] font-medium">
                                        <ZoomIn className="w-3 h-3" />
                                        Perbesar
                                      </span>
                                    </button>
                                  ) : (
                                    <span className="text-xs text-[#52667D]">Preview tidak tersedia</span>
                                  )}
                                </div>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Confirmation Modal for Reject */}
      {confirmRejectTarget && (
        <Modal
          isOpen={true}
          onClose={() => {
            if (!isSubmitting) setConfirmRejectTarget(null);
          }}
          title={`Confirm Rejection (${confirmRejectTarget.displayCode})`}
          description="Are you sure you want to reject this submission? This action excludes it from publishing."
        >
          <div className="space-y-4 text-xs">
            <div>
              <label className="block text-[#182637] font-medium mb-1">
                Reason for Rejection <span className="text-[#A3A3A3]">(Optional)</span>
              </label>
              <Input
                value={moderationReason}
                onChange={(e) => setModerationReason(e.target.value)}
                placeholder="e.g. Contains private contact info or off-topic content"
                className="h-11 sm:h-9 text-base sm:text-xs"
              />
            </div>
            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-2 border-t border-white/60">
              <Button
                variant="outline"
                size="md"
                disabled={isSubmitting}
                onClick={() => setConfirmRejectTarget(null)}
                className="w-full sm:w-auto"
              >
                Cancel
              </Button>
              <Button
                variant="destructive"
                size="md"
                isLoading={isSubmitting}
                onClick={() => handleModerate(confirmRejectTarget.dbId, "rejected", moderationReason)}
                className="w-full sm:w-auto"
              >
                Confirm Reject
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* Submission Detail Modal */}
      {selectedSubmission && (
        <Modal
          isOpen={true}
          onClose={handleCloseDetailModal}
          title={`Submission ${selectedSubmission.id}`}
          description={`Created at ${formatDateTime(selectedSubmission.createdAt)}`}
        >
          <div className="space-y-4 text-xs">
            {selectedSubmission.recipient && (
              <div>
                <span className="text-[#52667D] block mb-0.5">Recipient:</span>
                <p className="font-semibold text-[#182637] text-sm">
                  {selectedSubmission.recipient}
                </p>
              </div>
            )}

            <div>
              <span className="text-[#52667D] block mb-0.5">Message:</span>
              <p className="p-3 bg-white/60 border border-white/80 rounded-2xl text-sm text-[#182637] whitespace-pre-wrap leading-relaxed">
                {selectedSubmission.message}
              </p>
            </div>

            {/* Media Attachment Preview */}
            {selectedSubmission.mediaAsset && (
              <div className="space-y-1.5 pt-1">
                <span className="text-[#52667D] block">Attached Media:</span>
                <div className="p-3 bg-white/60 border border-white/80 rounded-2xl">
                  {loadingMedia && (
                    <p className="text-xs text-[#52667D]">Loading secure preview...</p>
                  )}
                  {activeMediaSignedUrl && selectedSubmission.mediaAsset.mimeType.startsWith("image/") && (
                    <div className="rounded overflow-hidden max-h-72 flex items-center justify-center bg-black/5">
                      <img
                        src={activeMediaSignedUrl}
                        alt="Submitted media preview"
                        className="max-h-72 object-contain"
                      />
                    </div>
                  )}
                  {activeMediaSignedUrl && selectedSubmission.mediaAsset.mimeType.startsWith("video/") && (
                    <video
                      src={activeMediaSignedUrl}
                      controls
                      className="w-full max-h-72 rounded bg-black"
                    />
                  )}
                  {!loadingMedia && !activeMediaSignedUrl && (
                    <p className="text-xs text-[#991B1B]">Media is deleted or preview unavailable.</p>
                  )}
                  <p className="text-[10px] text-[#52667D] mt-2">
                    {selectedSubmission.mediaAsset.mimeType} • {(selectedSubmission.mediaAsset.sizeBytes / 1024).toFixed(0)} KB
                  </p>
                </div>
              </div>
            )}

            {selectedSubmission.moderationNotes && (
              <div className="p-3 bg-[#FEFCE8] border border-[#FEF08A] rounded-lg text-[#854D0E] flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold block">Moderator Note:</span>
                  <span>{selectedSubmission.moderationNotes}</span>
                </div>
              </div>
            )}

            <div className="pt-4 border-t border-white/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <span className="text-[#52667D]">
                Status: {getStatusBadge(selectedSubmission.status)}
              </span>

              <div className="grid grid-cols-2 sm:flex gap-2">
                <Button
                  size="md"
                  variant="outline"
                  onClick={async () => {
                    const dbId = getDbId(selectedSubmission);
                    setIsSubmitting(true);
                    try {
                      const res = await retrySubmissionModeration(dbId);
                      if (res && "error" in res && res.error) {
                        showToast("error", res.error);
                      } else {
                        showToast("success", "Evaluasi AI berhasil dijalankan.");
                        router.refresh();
                      }
                    } catch {
                      showToast("error", "Gagal menjalankan evaluasi AI.");
                    } finally {
                      setIsSubmitting(false);
                    }
                  }}
                  disabled={isSubmitting}
                  className="w-full sm:w-auto text-xs inline-flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Re-evaluate AI</span>
                </Button>
                <Button
                  size="md"
                  variant="outline"
                  disabled={isSubmitting}
                  onClick={() =>
                    setConfirmRejectTarget({
                      dbId: getDbId(selectedSubmission),
                      displayCode: selectedSubmission.id,
                    })
                  }
                  className="w-full sm:w-auto text-xs"
                >
                  Reject
                </Button>
                <Button
                  size="md"
                  variant="primary"
                  disabled={isSubmitting}
                  onClick={() => handleModerate(getDbId(selectedSubmission), "approved")}
                  className="w-full sm:w-auto text-xs"
                >
                  Approve
                </Button>
              </div>
            </div>
          </div>
        </Modal>
      )}

      {/* Fullscreen Zoom / Lightbox Modal for Original Photo Inspection */}
      {zoomedImage && (
        <Modal
          isOpen={true}
          onClose={() => setZoomedImage(null)}
          title={zoomedImage.label}
          className="max-w-3xl"
        >
          <div className="flex flex-col items-center justify-center gap-3">
            <div className="w-full bg-[#F8FAFC] border border-[#6482A0]/20 rounded-2xl p-2 flex items-center justify-center max-h-[75dvh] overflow-auto">
              <img
                src={zoomedImage.url}
                alt={zoomedImage.label}
                className="max-h-[70dvh] w-auto max-w-full object-contain rounded-xl"
              />
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setZoomedImage(null)}
            >
              Tutup
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}
