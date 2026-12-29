"use client";

import * as React from "react";
import { formatDateTime } from "@/lib/utils";
import { InstagramIcon } from "@/components/ui/icons";
import { ExternalLink, RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { republishBatchAction } from "@/app/admin/social-actions";

interface PublicationItem {
  id: string;
  slide_order: number;
  submissions: {
    public_code: string;
    message: string;
  } | null;
}

interface PublishedBatch {
  id: string;
  scheduled_time: string;
  status: string;
  carousel_container_id?: string | null;
  story_container_id?: string | null;
  permalink?: string | null;
  published_at?: string | null;
  publication_items: PublicationItem[];
}

interface PublishedClientProps {
  initialData: {
    isConfigured: boolean;
    batches: PublishedBatch[];
  };
}

export function PublishedClient({ initialData }: PublishedClientProps) {
  const { batches } = initialData;
  const router = useRouter();
  const [uploadingId, setUploadingId] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<Awaited<ReturnType<typeof republishBatchAction>> | null>(null);

  const handleRepublish = async (batchId: string) => {
    if (uploadingId) return;
    setUploadingId(batchId);
    setResult(null);
    try {
      setResult(await republishBatchAction(batchId));
      router.refresh();
    } catch {
      setResult({ success: false, message: "Koneksi terputus. Cek Instagram dulu sebelum mencoba lagi." });
    } finally {
      setUploadingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="glass-panel rounded-3xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[#182637]">
            Sudah Tayang
          </h1>
        </div>
        <div className="text-xs font-semibold text-[#52667D] px-3 py-1.5 rounded-full bg-white/60 border border-white/80">
          {batches.length} postingan
        </div>
      </div>

      {result && (
        <div
          role="status"
          className={`p-4 rounded-2xl border text-sm ${
            result.success
              ? "bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]"
              : "bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]"
          }`}
        >
          <p className="font-semibold">{result.message}</p>
          <div className="flex flex-wrap gap-x-5">
            {result.permalink && (
              <a href={result.permalink} target="_blank" rel="noopener noreferrer" className="min-h-[44px] inline-flex items-center text-xs font-semibold underline">
                Lihat yang baru
              </a>
            )}
            {result.oldPermalink && (
              <a href={result.oldPermalink} target="_blank" rel="noopener noreferrer" className="min-h-[44px] inline-flex items-center text-xs font-semibold underline">
                Buka yang lama untuk dihapus
              </a>
            )}
          </div>
        </div>
      )}

      {batches.length === 0 ? (
        <div className="glass-panel-strong rounded-3xl p-8 sm:p-12 text-center">
          <div className="w-11 h-11 rounded-full bg-white/70 border border-white/85 flex items-center justify-center mx-auto mb-3 text-[#2563EB]">
            <InstagramIcon className="w-5 h-5" />
          </div>
          <h3 className="text-sm font-semibold text-[#182637]">
            Belum ada yang tayang
          </h3>
        </div>
      ) : (
        <div className="space-y-4">
          {batches.map((batch) => (
            <div
              key={batch.id}
              className="glass-panel-strong rounded-3xl p-5 space-y-4"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-white/60">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-[#182637]">
                      {formatDateTime(batch.published_at || batch.scheduled_time)}
                    </span>
                    {batch.status === "failed" ? (
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-red-500/12 text-red-700 border border-red-500/25">
                        Gagal tayang
                      </span>
                    ) : (
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-700 border border-emerald-500/25">
                        Tayang
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <button
                    type="button"
                    disabled={uploadingId !== null}
                    onClick={() => handleRepublish(batch.id)}
                    className="min-h-[44px] sm:min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#EFF6FF] border border-[#BFDBFE] text-[#2563EB] font-semibold hover:bg-[#DBEAFE] active:scale-[.96] transition disabled:opacity-50 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${uploadingId === batch.id ? "animate-spin" : ""}`} />
                    <span>{uploadingId === batch.id ? "Mengunggah, sekitar 1 menit..." : "Upload ulang"}</span>
                  </button>
                  {batch.permalink && (
                    <a
                      href={batch.permalink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/70 border border-white/85 text-[#2563EB] font-semibold hover:bg-white transition-colors"
                    >
                      <span>Lihat di Instagram</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              </div>

              {/* Submissions in this batch */}
              <div className="space-y-2">
                <span className="text-[11px] font-semibold text-[#52667D] uppercase tracking-wider block">
                  Isi postingan
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  {batch.publication_items?.map((item) => (
                    <div
                      key={item.id}
                      className="p-3 bg-white/65 border border-white/80 rounded-2xl"
                    >
                      <span className="font-mono text-[10px] text-[#52667D] block mb-0.5">
                        Slide {item.slide_order} ({item.submissions?.public_code || "tanpa kode"})
                      </span>
                      <p className="text-xs text-[#182637] line-clamp-2">
                        {item.submissions?.message || "Tidak ada isi"}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

    </div>
  );
}
