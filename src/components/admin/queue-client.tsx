"use client";

import * as React from "react";
import { Clock, Plus, Play, Eye } from "lucide-react";
import { enqueueSubmission, dequeueSubmission, cancelPublicationBatch } from "@/app/admin/actions";
import { dryRunPublishBatchAction, getThreadsBatchPreviewAction } from "@/app/admin/social-actions";
import { formatDateTime } from "@/lib/utils";
import { statusLabel } from "@/lib/status-labels";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { FormattedThreadsPayload } from "@/lib/threads/threads-formatter";

interface QueueBatch {
  id: string;
  scheduled_time: string;
  status: string;
  submission_id?: string | null;
  feed_asset_paths?: string[] | null;
  story_asset_path?: string | null;
  caption?: string | null;
  approved_for_publishing?: boolean;
  publication_items: Array<{
    id: string;
    slide_order: number;
    submission_id: string;
    submissions?: {
      id: string;
      public_code: string;
      message: string;
      recipient: string | null;
    };
  }>;
}

interface QueuedItem {
  id: string;
  public_code: string;
  recipient: string | null;
  message: string;
  created_at: string;
  media_assets?: Array<{
    id: string;
    mime_type?: string;
    media_type?: string;
  }>;
}

interface QueueClientProps {
  initialData: {
    isConfigured: boolean;
    batches: QueueBatch[];
    queuedSubmissions: QueuedItem[];
    approvedUnqueued: QueuedItem[];
  };
}

export function QueueClient({ initialData }: QueueClientProps) {
  const { batches, queuedSubmissions, approvedUnqueued } = initialData;
  const [isProcessing, setIsProcessing] = React.useState(false);
  const [testingBatchId, setTestingBatchId] = React.useState<string | null>(null);
  const [previewLoadingId, setPreviewLoadingId] = React.useState<string | null>(null);
  const [previewData, setPreviewData] = React.useState<{
    batchId: string;
    publicCode: string;
    payload: FormattedThreadsPayload;
  } | null>(null);
  const [dryRunReport, setDryRunReport] = React.useState<{
    batchId: string;
    overallStatus: string;
    deliveries: Array<{
      platform: string;
      publicationType: string;
      status: string;
      error?: string;
      payloadText?: string;
    }>;
  } | null>(null);

  const handlePreviewThreads = async (batchId: string) => {
    setPreviewLoadingId(batchId);
    try {
      const res = await getThreadsBatchPreviewAction(batchId);
      if (res.success && res.preview) {
        setPreviewData({
          batchId,
          publicCode: res.publicCode || "Fess",
          payload: res.preview,
        });
      } else {
        alert("Tampilan Threads gagal dimuat. Coba lagi.");
      }
    } catch {
      alert("Tampilan Threads gagal dimuat. Coba lagi.");
    } finally {
      setPreviewLoadingId(null);
    }
  };

  const handleEnqueue = async (id: string) => {
    setIsProcessing(true);
    await enqueueSubmission(id);
    setIsProcessing(false);
    window.location.reload();
  };

  const handleDequeue = async (id: string) => {
    setIsProcessing(true);
    await dequeueSubmission(id);
    setIsProcessing(false);
    window.location.reload();
  };

  const handleCancelBatch = async (batchId: string) => {
    if (!confirm("Batalkan jadwal ini? Fess-nya kembali ke antrean.")) return;
    setIsProcessing(true);
    await cancelPublicationBatch(batchId);
    setIsProcessing(false);
    window.location.reload();
  };

  const handleDryRun = async (batchId: string) => {
    setTestingBatchId(batchId);
    setDryRunReport(null);
    try {
      const res = await dryRunPublishBatchAction(batchId);
      if (res.success && res.report) {
        setDryRunReport(res.report);
      } else {
        alert("Uji coba gagal. Coba lagi.");
      }
    } catch {
      alert("Uji coba gagal. Coba lagi.");
    } finally {
      setTestingBatchId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-white/60">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#182637]">
            Antrean Tayang
          </h1>
          <p className="text-xs text-[#52667D] mt-0.5">
            Tayang jam 12.00, 15.00, dan 19.00 WIB
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="text-xs font-medium text-[#2563EB] bg-[#EFF6FF] px-2.5 py-1 rounded border border-[#DBEAFE]">
            {queuedSubmissions.length} fess di antrean
          </div>
        </div>
      </div>

      {/* Dry Run Report Dialog/Card */}
      {dryRunReport && (
        <div className="p-4 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl text-xs space-y-3">
          <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-2">
            <span className="font-semibold text-[#1E293B]">
              Hasil uji coba (tidak ada yang benar-benar tayang)
            </span>
            <span className={`px-2 py-0.5 rounded text-[11px] font-medium ${
              dryRunReport.overallStatus === "completed"
                ? "bg-[#DCFCE7] text-[#166534]"
                : "bg-[#FEF9C3] text-[#854D0E]"
            }`}>
              {statusLabel(dryRunReport.overallStatus)}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {dryRunReport.deliveries.map((d, i) => (
              <div key={i} className="p-2.5 bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg space-y-1">
                <div className="flex justify-between items-center">
                  <span className="font-semibold capitalize text-[#334155]">
                    {d.platform} {d.publicationType.includes("story") ? "Story" : d.publicationType.includes("reply") ? "Balasan" : "Postingan"}
                  </span>
                  <span className={`text-[10px] font-medium ${
                    d.status === "published" ? "text-[#16A34A]" : "text-[#DC2626]"
                  }`}>
                    {d.status === "published" ? "Siap tayang" : statusLabel(d.status)}
                  </span>
                </div>
                {d.error && <p className="text-[11px] text-[#DC2626]">Bagian ini belum bisa tayang.</p>}
                {d.payloadText && (
                  <div className="mt-1 pt-1 border-t border-[#E2E8F0]">
                    <span className="text-[10px] text-[#64748B] block font-mono">{d.payloadText.length} huruf</span>
                    <p className="text-[11px] text-[#0F172A] whitespace-pre-wrap font-sans bg-[#F1F5F9] p-2 rounded mt-0.5">
                      {d.payloadText}
                    </p>
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="flex justify-end pt-1">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setDryRunReport(null)}
              className="h-7 text-xs"
            >
              Tutup
            </Button>
          </div>
        </div>
      )}

      {/* Scheduled Batches Section */}
      <div className="space-y-4">
        <h2 className="text-sm font-semibold text-[#182637]">Sudah Dijadwalkan</h2>
        {batches.length === 0 ? (
          <div className="p-8 text-center bg-white/60 border border-white/80 rounded-2xl text-xs text-[#52667D]">
            Belum ada jadwal tayang
          </div>
        ) : (
          <div className="space-y-3">
            {batches.map((batch) => {
              const slideCount = batch.feed_asset_paths?.length || batch.publication_items?.length || 1;
              return (
                <div key={batch.id} className="p-4 glass-panel-strong rounded-3xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Clock className="w-4 h-4 text-[#2563EB]" />
                      <span className="text-xs font-semibold text-[#182637]">{formatDateTime(batch.scheduled_time)}</span>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 bg-[#FAFAFA] border border-white/75 rounded">{statusLabel(batch.status)}</span>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 bg-[#EFF6FF] text-[#2563EB] rounded">
                        {slideCount === 1 ? "1 slide" : `${slideCount} slide`}
                      </span>
                      {batch.story_asset_path && (
                        <span className="text-[10px] font-mono px-1.5 py-0.5 bg-[#FDF2F8] text-[#BE185D] rounded">
                          + Story
                        </span>
                      )}
                      <span className="text-[10px] font-mono px-1.5 py-0.5 bg-[#F0FDF4] text-[#166534] rounded">
                        + Threads
                      </span>
                    </div>
                    <p className="text-xs text-[#52667D]">
                      Tayang di Instagram dan Threads @bob.fess
                    </p>
                  </div>

                  <div className="flex items-center gap-2 self-end sm:self-auto">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => handlePreviewThreads(batch.id)}
                      disabled={previewLoadingId === batch.id || isProcessing}
                      className="h-8 text-xs cursor-pointer flex items-center gap-1 text-[#2563EB] border-[#BFDBFE] hover:bg-[#EFF6FF]"
                    >
                      <Eye className={`w-3.5 h-3.5 ${previewLoadingId === batch.id ? "animate-spin" : ""}`} />
                      <span>{previewLoadingId === batch.id ? "Memuat..." : "Lihat versi Threads"}</span>
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => handleDryRun(batch.id)}
                      disabled={testingBatchId === batch.id || isProcessing}
                      className="h-8 text-xs cursor-pointer flex items-center gap-1"
                    >
                      <Play className={`w-3 h-3 ${testingBatchId === batch.id ? "animate-spin" : ""}`} />
                      <span>{testingBatchId === batch.id ? "Menguji..." : "Uji coba"}</span>
                    </Button>
                    <button
                      onClick={() => handleCancelBatch(batch.id)}
                      disabled={isProcessing}
                      className="text-xs text-[#DC2626] hover:underline px-2 py-1 cursor-pointer"
                    >
                      Batalkan
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Queued Submissions */}
      <div className="space-y-4 pt-2">
        <h2 className="text-sm font-semibold text-[#182637]">Menunggu Jadwal</h2>
        {queuedSubmissions.length === 0 ? (
          <div className="p-6 text-center bg-white/60 border border-white/80 rounded-2xl text-xs text-[#52667D]">
            Antrean kosong
          </div>
        ) : (
          <div className="space-y-2.5">
            {queuedSubmissions.map((sub) => (
              <div key={sub.id} className="p-3.5 glass-panel-strong rounded-3xl flex items-center justify-between gap-3 text-xs">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="font-mono text-[11px] font-semibold text-[#182637]">{sub.public_code}</span>
                    {sub.recipient && <span className="text-[#52667D]">Untuk: {sub.recipient}</span>}
                    {sub.media_assets && sub.media_assets.length > 0 && (
                      <span className="text-[10px] bg-[#F3F4F6] text-[#4B5563] px-1.5 py-0.5 rounded">
                        {sub.media_assets[0].mime_type?.startsWith("video") ? "Video" : "Foto"}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#182637] truncate">&ldquo;{sub.message}&rdquo;</p>
                </div>
                <button
                  onClick={() => handleDequeue(sub.id)}
                  disabled={isProcessing}
                  className="text-xs text-[#52667D] hover:text-[#DC2626] px-2 py-1 cursor-pointer"
                >
                  Keluarkan
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Approved But Unqueued Submissions */}
      <div className="space-y-4 pt-2">
        <h2 className="text-sm font-semibold text-[#182637]">Disetujui, Belum Masuk Antrean</h2>
        {approvedUnqueued.length === 0 ? (
          <div className="p-6 text-center bg-white/60 border border-white/80 rounded-2xl text-xs text-[#52667D]">
            Tidak ada fess yang menunggu dimasukkan
          </div>
        ) : (
          <div className="space-y-2.5">
            {approvedUnqueued.map((sub) => (
              <div key={sub.id} className="p-3.5 glass-panel-strong rounded-3xl flex items-center justify-between gap-3 text-xs">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="font-mono text-[11px] font-semibold text-[#182637]">{sub.public_code}</span>
                    {sub.recipient && <span className="text-[#52667D]">Untuk: {sub.recipient}</span>}
                  </div>
                  <p className="text-xs text-[#182637] truncate">&ldquo;{sub.message}&rdquo;</p>
                </div>
                <button
                  onClick={() => handleEnqueue(sub.id)}
                  disabled={isProcessing}
                  className="px-3 py-1 bg-[#2563EB] text-white rounded text-xs font-medium inline-flex items-center gap-1 hover:bg-[#1D4ED8] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Masukkan</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Threads Payload Preview Modal */}
      {previewData && (
        <Modal
          isOpen={!!previewData}
          onClose={() => setPreviewData(null)}
          title={`Versi Threads ${previewData.publicCode}`}
        >
          <div className="space-y-4 text-xs">
            {/* Status overview */}
            <div className="flex items-center justify-between p-2.5 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg">
              <span className="text-[#64748B]">Bentuk:</span>
              <span className="font-semibold text-[#0F172A]">
                {previewData.payload.isMultiSlide ? "Postingan dan balasan" : "Satu postingan"}
              </span>
            </div>

            {/* Root Post (Slide 1) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#0F172A] flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#10B981]" />
                  Postingan
                </span>
                <span className={`font-mono text-[11px] ${
                  previewData.payload.rootPost.isExceedingLimit ? "text-[#DC2626] font-bold" : "text-[#64748B]"
                }`}>
                  {previewData.payload.rootPost.charCount} / 500 huruf
                </span>
              </div>
              <div className="p-3 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg">
                <p className="whitespace-pre-wrap font-sans text-xs text-[#0F172A] leading-relaxed">
                  {previewData.payload.rootPost.text}
                </p>
              </div>
              {previewData.payload.rootPost.error && (
                <p className="text-[11px] text-[#DC2626]">Tulisannya kepanjangan untuk Threads.</p>
              )}
            </div>

            {/* Threaded Reply (Slide 2, if multi-slide) */}
            {previewData.payload.replyPost && (
              <div className="space-y-1.5 pt-2 border-t border-[#E2E8F0]">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[#0F172A] flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-[#3B82F6]" />
                    Balasan
                  </span>
                  <span className={`font-mono text-[11px] ${
                    previewData.payload.replyPost.isExceedingLimit ? "text-[#DC2626] font-bold" : "text-[#64748B]"
                  }`}>
                    {previewData.payload.replyPost.charCount} / 500 huruf
                  </span>
                </div>
                <div className="p-3 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg">
                  <p className="whitespace-pre-wrap font-sans text-xs text-[#0F172A] leading-relaxed">
                    {previewData.payload.replyPost.text}
                  </p>
                </div>
                {previewData.payload.replyPost.error && (
                  <p className="text-[11px] text-[#DC2626]">Tulisannya kepanjangan untuk Threads.</p>
                )}
              </div>
            )}

            <div className="flex justify-end pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setPreviewData(null)}
                className="h-8 text-xs cursor-pointer"
              >
                Tutup
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}