"use client";

import * as React from "react";
import { Image as ImageIcon, X, Loader2, AlertCircle, RotateCcw } from "lucide-react";
import { optimizeImageClient } from "@/lib/media/client-optimizer";

export interface UploadedMediaData {
  reservationToken: string;
  storagePath: string;
  mimeType: string;
  mediaType: "image" | "video";
  sizeBytes: number;
}

interface MediaAttachmentProps {
  onMediaReady: (media: UploadedMediaData | null) => void;
  onUploadingChange: (uploading: boolean) => void;
  onUploadErrorChange?: (hasError: boolean) => void;
  turnstileToken?: string;
  uploadSessionToken?: string | null;
  isTurnstileEnabled?: boolean;
  onSessionTokenIssued?: (token: string, consumedTurnstile: boolean) => void;
  onSessionExpired?: () => void;
  disabled?: boolean;
}

export function MediaAttachment({
  onMediaReady,
  onUploadingChange,
  onUploadErrorChange,
  turnstileToken,
  uploadSessionToken,
  isTurnstileEnabled,
  onSessionTokenIssued,
  onSessionExpired,
  disabled,
}: MediaAttachmentProps) {
  const [file, setFile] = React.useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = React.useState<string | null>(null);
  const [uploading, setUploading] = React.useState(false);
  const [uploadProgress, setUploadProgress] = React.useState(0);
  const [uploadedData, setUploadedData] = React.useState<UploadedMediaData | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const uploadAttemptRef = React.useRef(0);

  // Clean up object URLs on unmount or file reset
  React.useEffect(() => {
    return () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  const releaseReservationIfPending = React.useCallback((media: UploadedMediaData | null) => {
    if (!media) return;
    fetch("/api/media/release", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        reservationToken: media.reservationToken,
        storagePath: media.storagePath,
      }),
    }).catch(() => {});
  }, []);

  const uploadPutWithProgress = (
    signedUrl: string,
    blob: Blob,
    mimeType: string,
    onProgress: (pct: number) => void
  ): Promise<void> => {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("PUT", signedUrl, true);
      xhr.setRequestHeader("Content-Type", mimeType);
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && ev.total > 0) {
          const pct = Math.min(98, Math.max(40, Math.round(40 + (ev.loaded / ev.total) * 58)));
          onProgress(pct);
        }
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve();
        } else {
          reject(new Error("Upload storage rejected."));
        }
      };
      xhr.onerror = () => reject(new Error("Network error during upload."));
      xhr.onabort = () => reject(new Error("Upload aborted."));
      xhr.send(blob);
    });
  };

  const startUpload = React.useCallback(
    async (selected: File) => {
      if (uploading) return;

      const attemptId = ++uploadAttemptRef.current;

      setError(null);
      onUploadErrorChange?.(false);
      setUploadProgress(10);
      setUploading(true);
      onUploadingChange(true);

      if (uploadedData) {
        releaseReservationIfPending(uploadedData);
        setUploadedData(null);
        onMediaReady(null);
      }

      if (isTurnstileEnabled && !turnstileToken && !uploadSessionToken) {
        if (attemptId !== uploadAttemptRef.current) return;
        setUploading(false);
        onUploadingChange(false);
        setError("Tunggu verifikasi keamanan selesai, lalu coba lagi.");
        onUploadErrorChange?.(true);
        return;
      }

      try {
        if (selected.size > 5 * 1024 * 1024) {
          throw new Error("Ukuran foto maksimal 5 MB.");
        }

        setUploadProgress(20);
        const optimized = await optimizeImageClient(selected);
        if (attemptId !== uploadAttemptRef.current) return;

        const uploadBlob = optimized.file;
        const targetMime = optimized.mimeType;

        if (uploadBlob.size > 5 * 1024 * 1024) {
          throw new Error("Ukuran foto maksimal 5 MB.");
        }

        setUploadProgress(35);

        const usedTurnstile = !uploadSessionToken && Boolean(turnstileToken);
        const urlRes = await fetch("/api/media/upload-url", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mimeType: targetMime,
            fileSize: uploadBlob.size,
            turnstileToken: usedTurnstile ? turnstileToken : undefined,
            uploadSessionToken: uploadSessionToken || undefined,
          }),
        });

        if (attemptId !== uploadAttemptRef.current) return;

        const urlData = await urlRes.json().catch(() => null);
        if (!urlRes.ok || !urlData?.success) {
          if (urlRes.status === 403 && (urlData?.code === "SESSION_EXPIRED" || urlData?.code === "TURNSTILE_FAILED")) {
            onSessionExpired?.();
          }
          throw new Error("Foto gagal diunggah. Coba lagi, ya.");
        }

        if (urlData.uploadSessionToken) {
          onSessionTokenIssued?.(urlData.uploadSessionToken, usedTurnstile);
        }

        setUploadProgress(45);

        await uploadPutWithProgress(urlData.signedUrl, uploadBlob, targetMime, (pct) => {
          if (attemptId === uploadAttemptRef.current) {
            setUploadProgress(pct);
          }
        });

        if (attemptId !== uploadAttemptRef.current) {
          // User removed/replaced attachment while upload finished; clean up orphaned upload
          releaseReservationIfPending({
            reservationToken: urlData.reservationToken,
            storagePath: urlData.path,
            mimeType: targetMime,
            mediaType: urlData.mediaType,
            sizeBytes: uploadBlob.size,
          });
          return;
        }

        const readyPayload: UploadedMediaData = {
          reservationToken: urlData.reservationToken,
          storagePath: urlData.path,
          mimeType: targetMime,
          mediaType: urlData.mediaType,
          sizeBytes: uploadBlob.size,
        };

        setUploadProgress(100);
        setUploading(false);
        setUploadedData(readyPayload);
        onUploadingChange(false);
        onUploadErrorChange?.(false);
        onMediaReady(readyPayload);
      } catch (err: unknown) {
        if (attemptId !== uploadAttemptRef.current) return;
        console.error("Upload workflow error:", err);
        const message =
          err instanceof Error && err.message.includes("5 MB")
            ? err.message
            : "Foto gagal diunggah. Coba lagi, ya.";
        setError(message);
        setUploading(false);
        onUploadingChange(false);
        onUploadErrorChange?.(true);
        onMediaReady(null);
      }
    },
    [
      uploading,
      uploadedData,
      isTurnstileEnabled,
      turnstileToken,
      uploadSessionToken,
      onMediaReady,
      onUploadingChange,
      onUploadErrorChange,
      onSessionTokenIssued,
      onSessionExpired,
      releaseReservationIfPending,
    ]
  );

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0];
    if (!selected) return;

    if (selected.type.startsWith("video/")) {
      setError("Saat ini hanya foto (JPEG, PNG, WebP) yang dapat dilampirkan.");
      onUploadErrorChange?.(true);
      return;
    }

    if (!selected.type.startsWith("image/")) {
      setError("Pilih file foto yang valid (JPEG, PNG, atau WebP).");
      onUploadErrorChange?.(true);
      return;
    }

    if (previewUrl) URL.revokeObjectURL(previewUrl);
    const localUrl = URL.createObjectURL(selected);
    setPreviewUrl(localUrl);
    setFile(selected);
    await startUpload(selected);
  };

  const handleRetry = async () => {
    if (!file || uploading) return;
    await startUpload(file);
  };

  const handleRemove = () => {
    uploadAttemptRef.current += 1;
    releaseReservationIfPending(uploadedData);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setFile(null);
    setPreviewUrl(null);
    setUploadedData(null);
    setError(null);
    setUploadProgress(0);
    setUploading(false);
    onUploadingChange(false);
    onUploadErrorChange?.(false);
    onMediaReady(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  return (
    <div className="space-y-2">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={handleFileSelect}
        disabled={disabled || uploading}
      />

      {/* When no file is selected: Minimal attachment selector */}
      {!file && (
        <div className="flex items-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={disabled || uploading}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-full border border-[#6482A0]/30 bg-white/85 hover:bg-white text-xs font-semibold text-[#182637] shadow-[inset_0_1px_1px_rgba(255,255,255,0.95),0_3px_10px_rgba(30,80,130,0.08)] transition-colors min-h-[40px] cursor-pointer"
          >
            <ImageIcon className="w-4 h-4 text-[#2563EB]" />
            <span>Tambah foto</span>
          </button>
          <span className="text-[11px] font-medium text-[#52667D]">Maks. 5 MB</span>
        </div>
      )}

      {/* Preview container */}
      {previewUrl && (
        <div className="relative border border-[#6482A0]/25 rounded-2xl p-2.5 bg-white/80 flex items-center justify-between gap-3 shadow-[inset_0_1px_1px_rgba(255,255,255,0.92)]">
          <div className="flex items-center gap-3 overflow-hidden min-w-0">
            <div className="w-12 h-12 rounded-xl bg-white overflow-hidden flex items-center justify-center shrink-0 border border-[#6482A0]/20">
              <img
                src={previewUrl}
                alt="Preview foto"
                className="w-full h-full object-cover"
              />
            </div>

            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-[#182637] truncate">
                {file?.name}
              </p>
              <div className="flex items-center gap-2 text-[11px] text-[#52667D] flex-wrap">
                <span>{(file?.size ? (file.size / 1024).toFixed(0) : "0")} KB</span>
                {uploading && (
                  <span className="inline-flex items-center gap-1 text-[#2563EB] font-medium">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    Mengunggah foto... ({uploadProgress}%)
                  </span>
                )}
                {!uploading && !error && uploadedData && (
                  <span className="text-emerald-700 font-semibold">
                    Siap · Foto siap dikirim.
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {!uploading && (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={disabled}
                className="px-2.5 py-1 text-[11px] font-semibold text-[#2563EB] hover:bg-[#2563EB]/10 rounded-full transition-colors cursor-pointer"
              >
                Ganti
              </button>
            )}
            <button
              type="button"
              onClick={handleRemove}
              disabled={disabled}
              className="p-2 text-[#52667D] hover:text-red-600 rounded-full min-h-[40px] min-w-[40px] flex items-center justify-center cursor-pointer"
              aria-label="Hapus foto"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Error alert with Retry */}
      {error && (
        <div className="p-3 bg-red-500/12 border border-red-500/25 rounded-2xl text-xs font-medium text-red-700 flex items-center justify-between gap-2">
          <div className="flex items-start gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
            <p className="leading-snug">{error}</p>
          </div>
          {file && !uploading && (
            <button
              type="button"
              onClick={handleRetry}
              disabled={disabled}
              className="shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white/85 hover:bg-white border border-red-500/30 text-[11px] font-semibold text-red-700 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Coba lagi</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
