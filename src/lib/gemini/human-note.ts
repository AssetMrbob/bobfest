/**
 * Menulis catatan peninjauan dengan bahasa sehari-hari.
 * Detail teknis (model, kategori, tingkat risiko) tetap tersimpan di system_logs.
 */

export type NoteKind =
  | "approved"
  | "looks_safe"
  | "needs_review"
  | "reject_suggested"
  | "privacy"
  | "photo"
  | "check_failed";

const OPENING: Record<NoteKind, string> = {
  approved: "Aman untuk tayang.",
  looks_safe: "Terlihat aman, tinggal menunggu persetujuanmu.",
  needs_review: "Perlu kamu cek dulu.",
  reject_suggested: "Sebaiknya ditolak, tapi keputusannya tetap di kamu.",
  privacy: "Perlu kamu cek dulu karena isinya sensitif.",
  photo: "Fotonya perlu kamu lihat dulu.",
  check_failed: "Pengecekan otomatis gagal, jadi perlu kamu cek sendiri.",
};

const PLAIN_WORDS: Array<[RegExp, string]> = [
  [/\bdoxx?ing\b/gi, "penyebaran data pribadi"],
  [/\bprompt injection\b/gi, "upaya mengakali sistem"],
  [/\bPII\b/g, "data pribadi"],
  [/\bcyber ?bullying\b/gi, "perundungan"],
  [/\bhate speech\b/gi, "ujaran kebencian"],
];

export function toPlainWords(text: string): string {
  return PLAIN_WORDS.reduce((acc, [pattern, plain]) => acc.replace(pattern, plain), text).trim();
}

export function buildHumanNote(kind: NoteKind, reason?: string | null, slide?: number | null): string {
  const parts = [OPENING[kind]];
  // Pesan kegagalan berisi detail teknis, jadi tidak ditampilkan.
  if (reason && kind !== "check_failed") parts.push(toPlainWords(reason));
  if (slide) parts.push(`Lihat slide ${slide}.`);
  return parts.join(" ");
}

// Format lama: [AI APPROVED | romance | Risiko: low · Slide 1] alasan (nama-model)
const OLD_NOTE = /^\[([A-Z_ ]+) \| [^|\]]* \| Risiko: \w+(?: · Slide (\d+))?\]\s*([\s\S]*?)(?:\s*\([\w.-]+\))?$/;

const OLD_LABEL_KIND: Record<string, NoteKind> = {
  "AI APPROVED": "approved",
  "AI NEEDS_REVIEW": "needs_review",
  "AI REJECT RECOMMENDED": "reject_suggested",
  "PRIVACY REVIEW": "privacy",
  "IMAGE PRIVACY REVIEW": "photo",
  "AI ERROR": "check_failed",
};

/** Mengubah catatan format lama yang sudah tersimpan. Catatan lain dibiarkan apa adanya. */
export function humanizeNote(note?: string | null, status?: string): string | undefined {
  if (!note) return undefined;
  const match = note.match(OLD_NOTE);
  if (!match) return note;
  let kind = OLD_LABEL_KIND[match[1]] || "needs_review";
  if (kind === "approved" && status === "needs_review") kind = "looks_safe";
  return buildHumanNote(kind, match[3], match[2] ? Number(match[2]) : null);
}
