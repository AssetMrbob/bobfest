export type TimestampFormatPreset =
  | "DD MMM YYYY · HH:mm WIB"
  | "DD/MM/YYYY · HH:mm"
  | "DD MMMM YYYY"
  | "HH:mm WIB";

export const TIMESTAMP_FORMAT_PRESETS: Array<{
  value: TimestampFormatPreset;
  label: string;
  example: string;
}> = [
  {
    value: "DD MMM YYYY · HH:mm WIB",
    label: "Tanggal & Jam (05 Des 2026 · 12:00 WIB)",
    example: "05 Des 2026 · 12:00 WIB",
  },
  {
    value: "DD/MM/YYYY · HH:mm",
    label: "Numerik & Jam (05/12/2026 · 12:00)",
    example: "05/12/2026 · 12:00",
  },
  {
    value: "DD MMMM YYYY",
    label: "Tanggal Lengkap (05 Desember 2026)",
    example: "05 Desember 2026",
  },
  {
    value: "HH:mm WIB",
    label: "Jam Saja (12:00 WIB)",
    example: "12:00 WIB",
  },
];

const ID_MONTHS_SHORT = [
  "Jan", "Feb", "Mar", "Apr", "Mei", "Jun",
  "Jul", "Agu", "Sep", "Okt", "Nov", "Des",
];

const ID_MONTHS_FULL = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];

/**
 * Formats a Date or ISO timestamp deterministically in Asia/Jakarta (WIB, UTC+7)
 * using Indonesian month abbreviations/names.
 */
export function formatPublicationTimestamp(
  dateInput: Date | string,
  format: TimestampFormatPreset = "DD MMM YYYY · HH:mm WIB"
): string {
  const parsed = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
  const validDate = Number.isNaN(parsed.getTime()) ? new Date() : parsed;

  // Convert UTC to Asia/Jakarta (UTC + 7)
  const jakartaOffsetMs = 7 * 60 * 60 * 1000;
  const wib = new Date(validDate.getTime() + jakartaOffsetMs);

  const day = wib.getUTCDate().toString().padStart(2, "0");
  const monthIdx = wib.getUTCMonth();
  const monthNum = (monthIdx + 1).toString().padStart(2, "0");
  const monthShort = ID_MONTHS_SHORT[monthIdx];
  const monthFull = ID_MONTHS_FULL[monthIdx];
  const year = wib.getUTCFullYear().toString();
  const hours = wib.getUTCHours().toString().padStart(2, "0");
  const minutes = wib.getUTCMinutes().toString().padStart(2, "0");

  switch (format) {
    case "DD/MM/YYYY · HH:mm":
      return `${day}/${monthNum}/${year} · ${hours}:${minutes}`;
    case "DD MMMM YYYY":
      return `${day} ${monthFull} ${year}`;
    case "HH:mm WIB":
      return `${hours}:${minutes} WIB`;
    case "DD MMM YYYY · HH:mm WIB":
    default:
      return `${day} ${monthShort} ${year} · ${hours}:${minutes} WIB`;
  }
}
