export const STATUS_LABEL: Record<string, string> = {
  all: "Semua",
  pending: "Menunggu dicek",
  needs_review: "Perlu ditinjau",
  approved: "Disetujui",
  queued: "Didahulukan",
  publishing: "Sedang tayang",
  published: "Sudah tayang",
  rejected: "Ditolak",
  failed: "Gagal tayang",
  scheduled: "Terjadwal",
  processing: "Diproses",
  completed: "Selesai",
  cancelled: "Dibatalkan",
  skipped: "Dilewati",
  ready: "Siap",
  retry_pending: "Akan dicoba lagi",
  partially_published: "Tayang sebagian",
};

export function statusLabel(status: string): string {
  return STATUS_LABEL[status] || status.replace(/_/g, " ");
}
