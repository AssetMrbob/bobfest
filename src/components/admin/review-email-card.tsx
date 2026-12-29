"use client";

import * as React from "react";
import { Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { sendTestReviewEmailAction } from "@/app/admin/actions";

export function ReviewEmailCard({ connected }: { connected: boolean }) {
  const [isSending, setIsSending] = React.useState(false);
  const [result, setResult] = React.useState<{ success: boolean; message: string } | null>(null);

  const handleTest = async () => {
    setIsSending(true);
    setResult(null);
    try {
      setResult(await sendTestReviewEmailAction());
    } catch {
      setResult({ success: false, message: "Email gagal dikirim. Coba lagi." });
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="glass-panel-strong rounded-3xl p-5 space-y-4">
      <div className="flex items-center justify-between gap-3 pb-2 border-b border-white/60">
        <div className="flex items-center gap-2">
          <Mail className="w-4 h-4 text-[#2563EB]" />
          <h2 className="text-sm font-semibold text-[#182637]">Notifikasi Email</h2>
        </div>
        <span
          className={`text-[11px] font-semibold px-2.5 py-1 rounded-full ${
            connected ? "bg-[#F0FDF4] text-[#166534]" : "bg-[#FEFCE8] text-[#854D0E]"
          }`}
        >
          {connected ? "Tersambung" : "Belum tersambung"}
        </span>
      </div>
      <Button type="button" variant="outline" size="md" disabled={!connected || isSending} onClick={handleTest}>
        {isSending ? "Mengirim..." : "Kirim email percobaan"}
      </Button>
      {result && (
        <p role="status" className={`text-xs font-medium ${result.success ? "text-[#166534]" : "text-[#991B1B]"}`}>
          {result.message}
        </p>
      )}
    </div>
  );
}
