"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, Clock, Copy, Check, ExternalLink, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { BUSINESS_RULES } from "@/lib/constants";
import { FormSubmissionState, FormErrors } from "@/lib/types/submission";
import { TurnstileWidget } from "@/components/public/turnstile-widget";
import { MediaAttachment, UploadedMediaData } from "@/components/public/media-attachment";

interface SlideState {
  message: string;
  mediaAttachment: UploadedMediaData | null;
  hasMediaPermission: boolean;
}

export function SubmissionForm() {
  const router = useRouter();
  const [slide1, setSlide1] = React.useState<SlideState>({
    message: "",
    mediaAttachment: null,
    hasMediaPermission: false,
  });
  const [hasSecondSlide, setHasSecondSlide] = React.useState(false);
  const [slide2, setSlide2] = React.useState<SlideState>({
    message: "",
    mediaAttachment: null,
    hasMediaPermission: false,
  });

  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  const isTurnstileEnabled = Boolean(siteKey && !siteKey.includes("placeholder"));

  const [turnstileToken, setTurnstileToken] = React.useState("");
  const [uploadSessionToken, setUploadSessionToken] = React.useState<string | null>(null);
  const [turnstileError, setTurnstileError] = React.useState<string | null>(null);
  const [turnstileResetSignal, setTurnstileResetSignal] = React.useState(0);
  const [slide1Uploading, setSlide1Uploading] = React.useState(false);
  const [slide2Uploading, setSlide2Uploading] = React.useState(false);
  const [slide1UploadFailed, setSlide1UploadFailed] = React.useState(false);
  const [slide2UploadFailed, setSlide2UploadFailed] = React.useState(false);
  const [formState, setFormState] = React.useState<FormSubmissionState>("idle");
  const isMediaUploading = slide1Uploading || slide2Uploading;
  const hasFailedMediaUpload = slide1UploadFailed || (hasSecondSlide && slide2UploadFailed);
  const [errors, setErrors] = React.useState<FormErrors>({});
  const [publicCode, setPublicCode] = React.useState<string | null>(null);
  const [trackingToken, setTrackingToken] = React.useState<string | null>(null);
  const [estimatedSchedule, setEstimatedSchedule] = React.useState<string | null>(null);
  const [copiedLink, setCopiedLink] = React.useState(false);

  const handleTurnstileVerify = React.useCallback((token: string) => {
    setTurnstileToken(token);
    setTurnstileError(null);
  }, []);

  const handleTurnstileExpire = React.useCallback(() => {
    setTurnstileToken("");
    setTurnstileError("Verifikasi keamanan kedaluwarsa. Memuat ulang...");
  }, []);

  const handleTurnstileError = React.useCallback(() => {
    setTurnstileToken("");
    setTurnstileError("Verifikasi keamanan gagal. Silakan coba lagi.");
  }, []);

  const handleTurnstileTimeout = React.useCallback(() => {
    setTurnstileToken("");
    setTurnstileError("Verifikasi keamanan habis waktu. Memuat ulang...");
  }, []);

  const validateForm = (): boolean => {
    const newErrors: FormErrors = {};

    // Validate Slide 1
    const s1Trimmed = slide1.message.trim();
    if (!s1Trimmed) {
      newErrors.message = "Cerita di slide 1 tidak boleh kosong.";
    } else if (s1Trimmed.length > BUSINESS_RULES.maxCharacterCount) {
      newErrors.message = `Cerita slide 1 maksimal ${BUSINESS_RULES.maxCharacterCount} karakter.`;
    }

    if (slide1.mediaAttachment && !slide1.hasMediaPermission) {
      newErrors.general = "Mohon centang persetujuan izin foto di slide 1.";
    }

    // Validate Slide 2 if enabled
    if (hasSecondSlide) {
      const s2Trimmed = slide2.message.trim();
      if (!s2Trimmed) {
        newErrors.general = "Cerita di slide 2 tidak boleh kosong.";
      } else if (s2Trimmed.length > BUSINESS_RULES.maxCharacterCount) {
        newErrors.general = `Cerita slide 2 maksimal ${BUSINESS_RULES.maxCharacterCount} karakter.`;
      }

      if (slide2.mediaAttachment && !slide2.hasMediaPermission) {
        newErrors.general = "Mohon centang persetujuan izin foto di slide 2.";
      }
    }

    if (hasFailedMediaUpload) {
      newErrors.general = "Foto gagal diunggah. Coba lagi atau hapus foto sebelum mengirim.";
    }

    if (isTurnstileEnabled && !turnstileToken && !uploadSessionToken) {
      newErrors.general = "Mohon selesaikan verifikasi keamanan terlebih dahulu.";
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!validateForm()) {
      return;
    }

    setFormState("submitting");
    setErrors({});

    const slidesPayload: Array<{
      slideOrder: 1 | 2;
      message: string;
      mediaAttachment?: UploadedMediaData;
    }> = [
      {
        slideOrder: 1,
        message: slide1.message.trim(),
        mediaAttachment: slide1.mediaAttachment || undefined,
      },
    ];

    if (hasSecondSlide && slide2.message.trim()) {
      slidesPayload.push({
        slideOrder: 2,
        message: slide2.message.trim(),
        mediaAttachment: slide2.mediaAttachment || undefined,
      });
    }

    try {
      const response = await fetch("/api/submissions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          // Support both legacy single message and multi-slide
          message: slide1.message.trim(),
          mediaAttachment: slide1.mediaAttachment || undefined,
          slides: slidesPayload,
          turnstileToken: turnstileToken || undefined,
          uploadSessionToken: uploadSessionToken || undefined,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        setFormState("error");
        setTurnstileToken("");
        if (response.status === 403) {
          setUploadSessionToken(null);
        }
        setTurnstileResetSignal((n) => n + 1);
        setErrors({
          general: data.error || "Gagal mengirim Fess. Silakan coba lagi.",
        });
        return;
      }

      setTurnstileToken("");
      setUploadSessionToken(null);
      setPublicCode(data.publicCode || null);
      setTrackingToken(data.trackingToken || null);
      if (data.estimatedSchedule?.formattedWib) {
        setEstimatedSchedule(data.estimatedSchedule.formattedWib);
      }
      setFormState("success");
    } catch {
      setFormState("error");
      setTurnstileToken("");
      setTurnstileResetSignal((n) => n + 1);
      setErrors({
        general: "Koneksi terganggu. Periksa internet kamu dan coba lagi.",
      });
    }
  };

  const handleCopyTrackingLink = async () => {
    if (!trackingToken) return;
    try {
      const fullUrl = `${window.location.origin}/track/${trackingToken}`;
      await navigator.clipboard.writeText(fullUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      // Fallback
    }
  };

  const handleReset = () => {
    setSlide1({ message: "", mediaAttachment: null, hasMediaPermission: false });
    setSlide2({ message: "", mediaAttachment: null, hasMediaPermission: false });
    setHasSecondSlide(false);
    setSlide1Uploading(false);
    setSlide2Uploading(false);
    setSlide1UploadFailed(false);
    setSlide2UploadFailed(false);
    setTurnstileToken("");
    setUploadSessionToken(null);
    setTurnstileError(null);
    setTurnstileResetSignal((n) => n + 1);
    setErrors({});
    setPublicCode(null);
    setTrackingToken(null);
    setEstimatedSchedule(null);
    setCopiedLink(false);
    setFormState("idle");
  };

  const handleSessionTokenIssued = React.useCallback(
    (token: string, consumedTurnstile: boolean) => {
      setUploadSessionToken(token);
      if (consumedTurnstile) {
        setTurnstileToken("");
        setTurnstileResetSignal((n) => n + 1);
      }
    },
    []
  );

  const handleSessionExpired = React.useCallback(() => {
    setUploadSessionToken(null);
    setTurnstileToken("");
    setTurnstileResetSignal((n) => n + 1);
  }, []);

  return (
    <div className="w-full">
      {formState === "success" && (
        <div
          className="glass-panel-strong rounded-[28px] p-6 sm:p-8 space-y-6 text-center"
          data-ref-code={publicCode || undefined}
        >
          <div className="w-12 h-12 bg-[#2563EB]/12 text-[#2563EB] border border-[#2563EB]/20 rounded-full flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-6 h-6" />
          </div>

          <div className="space-y-1.5">
            <h2 className="text-xl font-bold tracking-tight text-[#182637]">
              Fess berhasil dikirim!
            </h2>
            <p className="text-sm text-[#52667D]">
              Tunggu cerita kamu tayang, ya!
            </p>
          </div>

          {estimatedSchedule && (
            <div className="bg-white/65 border border-white/80 rounded-2xl p-5 max-w-sm mx-auto space-y-1.5 shadow-xs">
              <span className="text-xs font-semibold text-[#2563EB] block">
                Estimasi tayang jika disetujui
              </span>
              <div className="flex items-center justify-center gap-2 text-base sm:text-lg font-bold text-[#182637]">
                <Clock className="w-4 h-4 text-[#2563EB] shrink-0" />
                <span>{estimatedSchedule}</span>
              </div>
            </div>
          )}

          <div className="space-y-3 max-w-sm mx-auto pt-1">
            {trackingToken && (
              <>
                <Button
                  type="button"
                  onClick={() => router.push(`/track/${trackingToken}`)}
                  variant="primary"
                  size="lg"
                  className="w-full text-sm font-semibold inline-flex items-center justify-center gap-2"
                >
                  <ExternalLink className="w-4 h-4" />
                  <span>Lacak Fess Saya</span>
                </Button>

                <div>
                  <button
                    type="button"
                    onClick={handleCopyTrackingLink}
                    className="text-xs font-semibold text-[#2563EB] hover:text-[#1D4ED8] inline-flex items-center gap-1.5 py-1 transition-colors cursor-pointer"
                  >
                    {copiedLink ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedLink ? "Link tersalin!" : "Salin link pelacakan"}</span>
                  </button>
                </div>

                <p className="text-[11px] text-[#52667D]">
                  Simpan link untuk mengecek status Fess kamu.
                </p>
              </>
            )}

            <div className="pt-2">
              <button
                type="button"
                onClick={handleReset}
                className="text-xs font-medium text-[#52667D] hover:text-[#182637] underline transition-colors cursor-pointer"
              >
                Kirim Fess Lainnya
              </button>
            </div>
          </div>
        </div>
      )}

      {formState !== "success" && (
        <form onSubmit={handleSubmit} className="glass-panel-strong rounded-[28px] p-5 sm:p-6 space-y-4">
          {errors.general && (
            <div className="p-3.5 bg-red-500/12 border border-red-500/25 rounded-2xl text-xs font-medium text-red-700 flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errors.general}</span>
            </div>
          )}

          {/* SLIDE 1 CARD */}
          <div className="bg-white/45 border border-[#6482A0]/22 shadow-[inset_0_1px_1px_rgba(255,255,255,0.90)] rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between text-xs pb-1.5 border-b border-[#6482A0]/15">
              <span className="font-semibold text-[#182637]">Slide 1</span>
              <span className="text-[11px] font-mono text-[#52667D]">
                {slide1.message.length} / 500
              </span>
            </div>

            <Textarea
              id="slide1-message"
              placeholder="Tulis cerita kamu di sini..."
              value={slide1.message}
              onChange={(e) =>
                setSlide1((prev) => ({ ...prev, message: e.target.value }))
              }
              disabled={formState === "submitting"}
              maxLength={500}
              rows={4}
              className="text-base sm:text-sm"
            />
            {errors.message && (
              <span className="text-xs font-medium text-red-600">{errors.message}</span>
            )}

            <MediaAttachment
              onMediaReady={(media: UploadedMediaData | null) =>
                setSlide1((prev) => ({
                  ...prev,
                  mediaAttachment: media,
                  hasMediaPermission: media ? prev.hasMediaPermission : false,
                }))
              }
              onUploadingChange={setSlide1Uploading}
              onUploadErrorChange={setSlide1UploadFailed}
              turnstileToken={turnstileToken}
              uploadSessionToken={uploadSessionToken}
              isTurnstileEnabled={isTurnstileEnabled}
              onSessionTokenIssued={handleSessionTokenIssued}
              onSessionExpired={handleSessionExpired}
              disabled={formState === "submitting"}
            />
            {slide1.mediaAttachment && (
              <label className="flex items-center gap-2 text-xs text-[#52667D] mt-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={slide1.hasMediaPermission}
                  onChange={(e) =>
                    setSlide1((prev) => ({ ...prev, hasMediaPermission: e.target.checked }))
                  }
                  className="rounded border-white/80 text-[#2563EB]"
                />
                <span>Saya setuju dan memiliki izin untuk membagikan foto ini.</span>
              </label>
            )}
          </div>

          {/* SLIDE 2 CARD (Expandable) */}
          {hasSecondSlide ? (
            <div className="bg-white/45 border border-[#2563EB]/35 shadow-[inset_0_1px_1px_rgba(255,255,255,0.90)] rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between text-xs pb-1.5 border-b border-[#6482A0]/15">
                <span className="font-semibold text-[#182637]">Slide 2</span>
                <div className="flex items-center gap-3">
                  <span className="text-[11px] font-mono text-[#52667D]">
                    {slide2.message.length} / 500
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setHasSecondSlide(false);
                      setSlide2Uploading(false);
                      setSlide2UploadFailed(false);
                      setSlide2({
                        message: "",
                        mediaAttachment: null,
                        hasMediaPermission: false,
                      });
                    }}
                    className="text-red-600 hover:text-red-700 text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Hapus slide</span>
                  </button>
                </div>
              </div>

              <Textarea
                id="slide2-message"
                placeholder="Lanjutkan cerita di slide 2..."
                value={slide2.message}
                onChange={(e) =>
                  setSlide2((prev) => ({ ...prev, message: e.target.value }))
                }
                disabled={formState === "submitting"}
                maxLength={500}
                rows={4}
                className="text-base sm:text-sm"
              />

              <MediaAttachment
                onMediaReady={(media: UploadedMediaData | null) =>
                  setSlide2((prev) => ({
                    ...prev,
                    mediaAttachment: media,
                    hasMediaPermission: media ? prev.hasMediaPermission : false,
                  }))
                }
                onUploadingChange={setSlide2Uploading}
                onUploadErrorChange={setSlide2UploadFailed}
                turnstileToken={turnstileToken}
                uploadSessionToken={uploadSessionToken}
                isTurnstileEnabled={isTurnstileEnabled}
                onSessionTokenIssued={handleSessionTokenIssued}
                onSessionExpired={handleSessionExpired}
                disabled={formState === "submitting"}
              />
              {slide2.mediaAttachment && (
                <label className="flex items-center gap-2 text-xs text-[#52667D] mt-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={slide2.hasMediaPermission}
                    onChange={(e) =>
                      setSlide2((prev) => ({ ...prev, hasMediaPermission: e.target.checked }))
                    }
                    className="rounded border-white/80 text-[#2563EB]"
                  />
                  <span>Saya setuju dan memiliki izin untuk membagikan foto ini.</span>
                </label>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setHasSecondSlide(true)}
              className="w-full py-2.5 border border-dashed border-[#6482A0]/40 hover:border-[#2563EB]/70 bg-white/50 hover:bg-white/80 rounded-2xl text-xs font-semibold text-[#52667D] hover:text-[#2563EB] shadow-[inset_0_1px_1px_rgba(255,255,255,0.85)] inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah slide</span>
            </button>
          )}

          {/* Cloudflare Turnstile */}
          <div className="pt-1 space-y-1.5">
            <TurnstileWidget
              onVerify={handleTurnstileVerify}
              onExpire={handleTurnstileExpire}
              onError={handleTurnstileError}
              onTimeout={handleTurnstileTimeout}
              resetSignal={turnstileResetSignal}
            />
            {turnstileError && (
              <p className="text-[11px] font-medium text-red-600 text-center">
                {turnstileError}
              </p>
            )}
          </div>

          {/* Submit Button */}
          <Button
            type="submit"
            variant="primary"
            size="lg"
            disabled={
              formState === "submitting" ||
              isMediaUploading ||
              hasFailedMediaUpload ||
              (isTurnstileEnabled && !turnstileToken && !uploadSessionToken)
            }
            className="w-full h-12 rounded-full text-sm font-semibold"
          >
            {formState === "submitting"
              ? "Sedang mengirim..."
              : isMediaUploading
              ? "Mengunggah foto..."
              : hasFailedMediaUpload
              ? "Perbaiki unggahan foto terlebih dahulu"
              : isTurnstileEnabled && !turnstileToken && !uploadSessionToken
              ? "Menunggu verifikasi keamanan..."
              : "Kirim Fess"}
          </Button>

          <p className="text-[11px] text-[#52667D] text-center leading-relaxed">
            Anonim · Jadwal tayang: 12.00, 15.00, dan 19.00 WIB
          </p>
        </form>
      )}
    </div>
  );
}
