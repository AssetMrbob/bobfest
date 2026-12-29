import nodemailer from "nodemailer";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { APP_CONFIG } from "@/lib/constants";
import { humanizeNote } from "@/lib/gemini/human-note";
import { fetchReviewItems } from "./review-items";

const SENT_EVENT = "REVIEW_EMAIL_SENT";
const FAILED_EVENT = "REVIEW_EMAIL_FAILED";
const MAX_LISTED = 10;

function getEmailConfig() {
  const user = process.env.GMAIL_USER?.trim();
  // Google menampilkan sandi aplikasi dengan spasi, padahal spasinya bukan bagian dari sandi.
  const pass = process.env.GMAIL_APP_PASSWORD?.replace(/\s/g, "");
  if (!user || !pass) return null;
  return { user, pass, to: process.env.REVIEW_EMAIL_TO?.trim() || user };
}

export function isReviewEmailConfigured(): boolean {
  return getEmailConfig() !== null;
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Isi fess sengaja tidak disertakan karena bisa memuat data pribadi orang. */
export function buildReviewEmail(items: Array<{ code: string; reason: string }>, link: string) {
  const listed = items.slice(0, MAX_LISTED);
  const rest = items.length - listed.length;
  const subject = `${items.length} fess perlu kamu tinjau`;
  const more = rest > 0 ? `Dan ${rest} fess lainnya.` : "";

  const text = [subject, "", ...listed.map((i) => `${i.code}\n${i.reason}\n`), more, `Tinjau sekarang: ${link}`]
    .filter((line, idx) => line || idx === 1)
    .join("\n");

  const rows = listed
    .map(
      (i) =>
        `<div style="padding:12px 14px;margin-bottom:8px;background:#eff6ff;border-radius:14px"><div style="font-size:12px;color:#52667d">${escapeHtml(i.code)}</div><div style="font-size:15px;color:#182637;line-height:1.5">${escapeHtml(i.reason)}</div></div>`
    )
    .join("");
  const html = `<div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;padding:20px"><div style="font-size:18px;font-weight:bold;color:#2563eb;margin-bottom:16px">BOBFESS</div><div style="font-size:20px;font-weight:bold;color:#182637;margin-bottom:14px">${subject}</div>${rows}${more ? `<div style="font-size:14px;color:#52667d;margin-bottom:8px">${more}</div>` : ""}<a href="${link}" style="display:inline-block;margin-top:10px;padding:13px 24px;background:#2563eb;color:#ffffff;text-decoration:none;border-radius:999px;font-weight:bold;font-size:15px">Tinjau sekarang</a></div>`;

  return { subject, text, html };
}

async function sendMail(message: { subject: string; text: string; html: string }): Promise<void> {
  const config = getEmailConfig();
  if (!config) throw new Error("Email belum disambungkan.");
  const transport = nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: { user: config.user, pass: config.pass },
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 10000,
  });
  await transport.sendMail({ from: { name: "BOBFESS", address: config.user }, to: config.to, ...message });
}

export async function sendTestReviewEmail(): Promise<void> {
  await sendMail(
    buildReviewEmail(
      [{ code: "Email percobaan", reason: "Notifikasi email BOBFESS sudah tersambung." }],
      `${APP_CONFIG.officialUrl}/admin/inbox`
    )
  );
}

/**
 * Mengirim satu email untuk semua fess yang baru butuh ditinjau.
 * Tiap fess hanya diberitahukan sekali. Tidak pernah melempar error ke pemanggil.
 */
export async function notifyReviewByEmail(): Promise<number> {
  if (!isReviewEmailConfigured()) return 0;
  const supabase = createAdminSupabaseClient();

  try {
    const { review, stuck } = await fetchReviewItems(50);
    const candidates = [
      ...review
        .filter((row) => row.moderation_status !== "reviewed")
        .map((row) => ({
          key: row.id,
          code: row.public_code || "Fess",
          reason: humanizeNote(row.moderation_reason, row.status) || "Perlu kamu cek dulu.",
        })),
      ...stuck.map((row) => ({
        key: `${row.id}:pending`,
        code: row.public_code || "Fess",
        reason: "Belum sempat dicek otomatis lebih dari 30 menit.",
      })),
    ];
    if (candidates.length === 0) return 0;

    const { data: sentLogs, error: logError } = await supabase
      .from("system_logs")
      .select("metadata")
      .eq("event_type", SENT_EVENT)
      .order("created_at", { ascending: false })
      .limit(500);
    // Tanpa riwayat kirim, email yang sama bisa terkirim tiap 5 menit.
    if (logError) throw new Error(`Sent log unavailable: ${logError.message}`);

    const sent = new Set((sentLogs || []).flatMap((log) => ((log.metadata as { keys?: string[] } | null)?.keys) || []));
    const fresh = candidates.filter((item) => !sent.has(item.key));
    if (fresh.length === 0) return 0;

    const onlyStuck = fresh.every((item) => item.key.endsWith(":pending"));
    const link = `${APP_CONFIG.officialUrl}/admin/inbox?status=${onlyStuck ? "pending" : "needs_review"}`;
    await sendMail(buildReviewEmail(fresh, link));

    const { error: saveError } = await supabase.from("system_logs").insert({
      event_type: SENT_EVENT,
      severity: "info",
      metadata: { keys: fresh.map((item) => item.key), count: fresh.length },
    });
    if (saveError) console.error("[ReviewEmail] Could not record sent email:", saveError.message);
    return fresh.length;
  } catch (err) {
    console.error("[ReviewEmail] Failed:", (err as Error).message);
    const sixHoursAgo = new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString();
    const { data: recent } = await supabase
      .from("system_logs")
      .select("id")
      .eq("event_type", FAILED_EVENT)
      .gte("created_at", sixHoursAgo)
      .limit(1);
    if (!recent || recent.length === 0) {
      await supabase.from("system_logs").insert({ event_type: FAILED_EVENT, severity: "error", metadata: {} });
    }
    return 0;
  }
}
