"use client";

import * as React from "react";
import { formatDateTime } from "@/lib/utils";
import { InstagramIcon } from "@/components/ui/icons";
import { ExternalLink } from "lucide-react";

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

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="glass-panel rounded-3xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[#182637]">
            Published Archive
          </h1>
          <p className="text-xs font-medium text-[#52667D] mt-0.5">
            Historical log of published Instagram feed carousels and companion stories.
          </p>
        </div>
        <div className="text-xs font-semibold text-[#52667D] px-3 py-1.5 rounded-full bg-white/60 border border-white/80">
          Total Published: {batches.length} batches
        </div>
      </div>

      {batches.length === 0 ? (
        <div className="glass-panel-strong rounded-3xl p-8 sm:p-12 text-center">
          <div className="w-11 h-11 rounded-full bg-white/70 border border-white/85 flex items-center justify-center mx-auto mb-3 text-[#2563EB]">
            <InstagramIcon className="w-5 h-5" />
          </div>
          <h3 className="text-sm font-semibold text-[#182637]">
            No published posts yet
          </h3>
          <p className="text-xs text-[#52667D] mt-1 max-w-sm mx-auto">
            Once scheduled batches publish via Instagram Graph API, records and live Instagram links will appear here.
          </p>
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
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-700 border border-emerald-500/25">
                      Published
                    </span>
                  </div>
                  <div className="flex items-center gap-3 text-xs text-[#52667D] mt-1">
                    <span>ID: {batch.id.slice(0, 8)}</span>
                    {batch.carousel_container_id && (
                      <span>Container ID: {batch.carousel_container_id}</span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-3 text-xs">
                  {batch.permalink && (
                    <a
                      href={batch.permalink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/70 border border-white/85 text-[#2563EB] font-semibold hover:bg-white transition-colors"
                    >
                      <span>View on Instagram</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              </div>

              {/* Submissions in this batch */}
              <div className="space-y-2">
                <span className="text-[11px] font-semibold text-[#52667D] uppercase tracking-wider block">
                  Included Submissions ({batch.publication_items?.length || 0}):
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  {batch.publication_items?.map((item) => (
                    <div
                      key={item.id}
                      className="p-3 bg-white/65 border border-white/80 rounded-2xl"
                    >
                      <span className="font-mono text-[10px] text-[#52667D] block mb-0.5">
                        Slide {item.slide_order} · Ref: {item.submissions?.public_code || "Unknown"}
                      </span>
                      <p className="text-xs text-[#182637] line-clamp-2">
                        {item.submissions?.message || "No content"}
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
