import assert from "node:assert/strict";
import http from "node:http";
import nodemailer from "nodemailer";

// Database dan pengiriman email palsu, jadi tes ini tidak menyentuh data asli.
type Log = { id: string; event_type: string; metadata: unknown; created_at: string };
const logs: Log[] = [];
let review: Array<Record<string, unknown>> = [];

const server = http.createServer((req, res) => {
  const url = new URL(req.url!, "http://x");
  const send = (body: unknown[]) => {
    res.setHeader("content-type", "application/json");
    res.setHeader("content-range", `0-${body.length}/${body.length}`);
    res.end(JSON.stringify(body));
  };
  if (url.pathname.endsWith("/submissions")) {
    return send(url.searchParams.get("status") === "eq.needs_review" ? review : []);
  }
  if (req.method === "POST") {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      logs.push({ id: String(logs.length), created_at: new Date().toISOString(), ...JSON.parse(raw) });
      res.statusCode = 201;
      res.end();
    });
    return;
  }
  send(logs.filter((l) => `eq.${l.event_type}` === url.searchParams.get("event_type")));
});

const fess = (id: string, moderation_status: string) => ({
  id,
  public_code: `MF-${id}`,
  message: "RAHASIA 08123456789",
  status: "needs_review",
  moderation_status,
  moderation_reason: "Perlu kamu cek dulu. Ada <keluhan> soal camp.",
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
});

server.listen(0, async () => {
  const { port } = server.address() as { port: number };
  process.env.NEXT_PUBLIC_SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.SUPABASE_SECRET_KEY = "kunci-palsu-untuk-tes";
  const mails: Array<{ to: string; subject: string; text: string; html: string }> = [];
  let broken = false;
  nodemailer.createTransport = (() => ({
    sendMail: async (mail: (typeof mails)[number]) => {
      if (broken) throw new Error("ditolak");
      mails.push(mail);
    },
  })) as unknown as typeof nodemailer.createTransport;

  const { notifyReviewByEmail } = await import("../src/lib/notifications/review-email");
  review = [fess("A", "ai_needs_review"), fess("B", "ai_error"), fess("C", "reviewed")];
  assert.equal(await notifyReviewByEmail(), 0, "tanpa sandi, tidak mengirim apa pun");

  process.env.GMAIL_USER = "admin@contoh.test";
  process.env.GMAIL_APP_PASSWORD = "abcd efgh";
  assert.equal(await notifyReviewByEmail(), 2, "yang ditandai admin sendiri tidak dikirim");
  assert.equal(mails[0].to, "admin@contoh.test");
  assert.equal(mails[0].subject, "2 fess perlu kamu tinjau");
  assert.ok(!mails[0].html.includes("08123456789") && !mails[0].text.includes("08123456789"), "isi fess tidak ikut");
  assert.ok(mails[0].html.includes("&lt;keluhan&gt;"), "tulisan di email aman dari HTML");
  assert.equal(await notifyReviewByEmail(), 0, "tidak dikirim dua kali");

  review.push(fess("D", "ai_needs_review"));
  broken = true;
  assert.equal(await notifyReviewByEmail(), 0);
  assert.equal(await notifyReviewByEmail(), 0);
  assert.equal(logs.filter((l) => l.event_type === "REVIEW_EMAIL_FAILED").length, 1, "gagal dicatat sekali");
  broken = false;
  assert.equal(await notifyReviewByEmail(), 1, "dicoba lagi setelah gagal");
  console.log("review-email: ok");
  server.close();
});
