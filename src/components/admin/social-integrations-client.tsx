"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InstagramIcon } from "@/components/ui/icons";
import {
  MessageSquare,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Send,
  ShieldCheck,
  Palette,
} from "lucide-react";
import {
  testInstagramConnectionAction,
  syncInstagramUsernameAction,
  testThreadsConnectionAction,
  syncThreadsUsernameAction,
  refreshThreadsTokenAction,
  updateSocialSettingsAction,
  getBrandSettingsAction,
  updateBrandSettingsAction,
} from "@/app/admin/social-actions";
import { BrandSettings } from "@/lib/brand/brand-service";
import { formatThreadsPayload } from "@/lib/threads/threads-formatter";

function connectionHelp(status: string) {
  if (status === "username_changed") return "Nama akun di aplikasinya sudah diganti. Pakai nama yang baru supaya cocok.";
  if (status === "mismatch") return "Akun yang tersambung bukan akun BOBFESS, jadi penayangan ditahan.";
  return "Coba periksa lagi. Kalau tetap gagal, izin akunnya perlu disambungkan ulang.";
}

interface SocialIntegrationsClientProps {
  initialSettings: {
    instagram_feed_enabled?: boolean;
    instagram_story_enabled?: boolean;
    threads_enabled?: boolean;
    threads_reply_enabled?: boolean;
    threads_prefix?: string;
    threads_suffix?: string;
    threads_show_ref_code?: boolean;
    [key: string]: unknown;
  };
}

export function SocialIntegrationsClient({ initialSettings }: SocialIntegrationsClientProps) {
  const [isTestingIg, setIsTestingIg] = React.useState(false);
  const [isSyncingIg, setIsSyncingIg] = React.useState(false);
  const [isTestingThreads, setIsTestingThreads] = React.useState(false);
  const [isSyncingThreads, setIsSyncingThreads] = React.useState(false);
  const [isRefreshingThreads, setIsRefreshingThreads] = React.useState(false);
  const [isSavingSettings, setIsSavingSettings] = React.useState(false);
  const [isSavingBrand, setIsSavingBrand] = React.useState(false);

  const [igResult, setIgResult] = React.useState<{
    status: string;
    username?: string;
    id?: string;
    permissions?: string[];
    error?: string;
    detectedUsername?: string;
  } | null>(null);

  const [threadsResult, setThreadsResult] = React.useState<{
    status: string;
    username?: string;
    id?: string;
    error?: string;
    detectedUsername?: string;
  } | null>(null);

  const [threadsRefreshMsg, setThreadsRefreshMsg] = React.useState<string | null>(null);

  // Form states
  const [igFeed, setIgFeed] = React.useState(initialSettings.instagram_feed_enabled !== false);
  const [igStory, setIgStory] = React.useState(initialSettings.instagram_story_enabled !== false);
  const [threadsEnabled, setThreadsEnabled] = React.useState(initialSettings.threads_enabled !== false);
  const [threadsReply, setThreadsReply] = React.useState(initialSettings.threads_reply_enabled !== false);
  const [threadsPrefix, setThreadsPrefix] = React.useState(initialSettings.threads_prefix || "");
  const [threadsSuffix, setThreadsSuffix] = React.useState(initialSettings.threads_suffix || "");
  const [threadsShowRefCode, setThreadsShowRefCode] = React.useState(Boolean(initialSettings.threads_show_ref_code));
  const [livePreviewTab, setLivePreviewTab] = React.useState<"single" | "multi">("single");
  const [saveSuccess, setSaveSuccess] = React.useState(false);
  const [brandSuccess, setBrandSuccess] = React.useState(false);

  // Dynamic Brand Settings state
  const [brandSettings, setBrandSettings] = React.useState<BrandSettings>({
    brand_name: "BOBFESS",
    short_brand_name: "BOBFESS",
    tagline: "Tell Your Untold Story",
    logo_url: "/logo.png",
    favicon_url: "/favicon.png",
    instagram_username: "bob.fess",
    instagram_url: "https://www.instagram.com/bob.fess/",
    threads_username: "bob.fess",
    threads_url: "https://www.threads.com/@bob.fess",
    managed_by: "Mr.BOB Kampung Inggris",
    footer_text: "BOBFESS adalah ruang berbagi cerita, pengalaman, dan pesan anonim untuk komunitas Kampung Inggris.",
    default_caption: "Ada cerita yang belum sempat kamu sampaikan?\n\nYuk, kirim Fess secara anonim melalui kampunginggrisfess.my.id\n\n#BOBFESS #KampungInggris #Pare",
  });

  React.useEffect(() => {
    getBrandSettingsAction().then((data) => {
      if (data) setBrandSettings(data);
    });
  }, []);

  const handleTestInstagram = async () => {
    setIsTestingIg(true);
    setIgResult(null);
    try {
      const res = await testInstagramConnectionAction();
      setIgResult(res);
    } catch (e) {
      setIgResult({ status: "error", error: (e as Error).message });
    } finally {
      setIsTestingIg(false);
    }
  };

  const handleSyncInstagramUsername = async () => {
    if (!igResult?.detectedUsername) return;
    setIsSyncingIg(true);
    try {
      const res = await syncInstagramUsernameAction(igResult.detectedUsername);
      if (res.success) {
        setIgResult({
          status: "connected",
          username: igResult.detectedUsername,
          id: igResult.id,
          permissions: igResult.permissions,
        });
      }
    } finally {
      setIsSyncingIg(false);
    }
  };

  const handleTestThreads = async () => {
    setIsTestingThreads(true);
    setThreadsResult(null);
    try {
      const res = await testThreadsConnectionAction();
      setThreadsResult(res);
    } catch (e) {
      setThreadsResult({ status: "error", error: (e as Error).message });
    } finally {
      setIsTestingThreads(false);
    }
  };

  const handleSyncThreadsUsername = async () => {
    if (!threadsResult?.detectedUsername) return;
    setIsSyncingThreads(true);
    try {
      const res = await syncThreadsUsernameAction(threadsResult.detectedUsername);
      if (res.success) {
        setThreadsResult({
          status: "connected",
          username: threadsResult.detectedUsername,
          id: threadsResult.id,
        });
      }
    } finally {
      setIsSyncingThreads(false);
    }
  };

  const handleRefreshThreads = async () => {
    setIsRefreshingThreads(true);
    setThreadsRefreshMsg(null);
    try {
      const res = await refreshThreadsTokenAction();
      if (res.success) {
        setThreadsRefreshMsg("Izin Threads diperpanjang 60 hari.");
      } else {
        setThreadsRefreshMsg("Izin Threads gagal diperpanjang. Coba lagi.");
      }
    } catch {
      setThreadsRefreshMsg("Izin Threads gagal diperpanjang. Coba lagi.");
    } finally {
      setIsRefreshingThreads(false);
    }
  };

  const handleSavePreferences = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingSettings(true);
    setSaveSuccess(false);
    try {
      const res = await updateSocialSettingsAction({
        instagramFeedEnabled: igFeed,
        instagramStoryEnabled: igStory,
        threadsEnabled,
        threadsReplyEnabled: threadsReply,
        threadsPrefix,
        threadsSuffix,
        threadsShowRefCode,
      });
      if (res.success) {
        setSaveSuccess(true);
        setTimeout(() => setSaveSuccess(false), 3000);
      }
    } finally {
      setIsSavingSettings(false);
    }
  };

  const handleSaveBrandSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingBrand(true);
    setBrandSuccess(false);
    try {
      const res = await updateBrandSettingsAction(brandSettings);
      if (res.success) {
        setBrandSuccess(true);
        setTimeout(() => setBrandSuccess(false), 3000);
      }
    } finally {
      setIsSavingBrand(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Platform Connection Health Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Instagram Card */}
        <div className="glass-panel-strong rounded-3xl p-5 space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-white/60">
            <div className="flex items-center gap-2">
              <InstagramIcon className="w-4 h-4 text-[#2563EB]" />
              <h3 className="text-sm font-semibold text-[#182637]">Instagram</h3>
            </div>
          </div>

          <div className="space-y-2 text-xs">
            <div className="flex justify-between py-1 border-b border-[#F5F5F5]">
              <span className="text-[#52667D]">Akun:</span>
              <span className="font-semibold text-[#182637]">@{brandSettings.instagram_username || "bob.fess"}</span>
            </div>
            <div className="flex justify-between py-1 border-b border-[#F5F5F5]">
              <span className="text-[#52667D]">Nomor akun:</span>
              <span className="font-mono text-[#182637]">17841480301270114</span>
            </div>
            <div className="flex justify-between py-1 border-b border-[#F5F5F5]">
              <span className="text-[#52667D]">Izin:</span>
              <span className="text-[#2563EB]">Menayangkan postingan</span>
            </div>
          </div>

          {igResult && (
            <div
              className={`p-3 rounded-lg text-xs flex items-start gap-2 ${
                igResult.status === "connected"
                  ? "bg-[#F0FDF4] border border-[#DCFCE7] text-[#166534]"
                  : igResult.status === "username_changed"
                  ? "bg-[#FFFBEB] border border-[#FEF3C7] text-[#B45309]"
                  : "bg-[#FEF2F2] border border-[#FEE2E2] text-[#991B1B]"
              }`}
            >
              {igResult.status === "connected" ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 text-[#16A34A] mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 text-[#D97706] mt-0.5" />
              )}
              <div className="flex-1 space-y-1">
                <p className="font-semibold">
                  {igResult.status === "connected"
                    ? `Tersambung ke @${igResult.username}`
                    : igResult.status === "username_changed"
                    ? "Nama akun berubah"
                    : "Instagram belum tersambung"}
                </p>
                {igResult.error && <p className="leading-relaxed">{connectionHelp(igResult.status)}</p>}
                {igResult.permissions && (
                  <p className="text-[11px] text-[#166534]">
                    Semua izin yang dibutuhkan sudah ada
                  </p>
                )}
                {igResult.status === "username_changed" && igResult.detectedUsername && (
                  <Button
                    type="button"
                    onClick={handleSyncInstagramUsername}
                    disabled={isSyncingIg}
                    className="mt-2 h-7 px-2.5 text-xs bg-[#D97706] hover:bg-[#B45309] text-white"
                  >
                    {isSyncingIg ? "Menyimpan..." : `Pakai @${igResult.detectedUsername}`}
                  </Button>
                )}
              </div>
            </div>
          )}

          <Button
            type="button"
            variant="outline"
            onClick={handleTestInstagram}
            disabled={isTestingIg}
            className="w-full h-9 text-xs flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isTestingIg ? "animate-spin" : ""}`} />
            {isTestingIg ? "Memeriksa..." : "Periksa sambungan"}
          </Button>
        </div>

        {/* Threads Card */}
        <div className="glass-panel-strong rounded-3xl p-5 space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-white/60">
            <div className="flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-[#2563EB]" />
              <h3 className="text-sm font-semibold text-[#182637]">Threads</h3>
            </div>
          </div>

          <div className="space-y-2 text-xs">
            <div className="flex justify-between py-1 border-b border-[#F5F5F5]">
              <span className="text-[#52667D]">Akun:</span>
              <span className="font-semibold text-[#182637]">@{brandSettings.threads_username || "bob.fess"}</span>
            </div>
            <div className="flex justify-between py-1 border-b border-[#F5F5F5]">
              <span className="text-[#52667D]">Nomor akun:</span>
              <span className="font-mono text-[#182637]">29202039439462395</span>
            </div>
            <div className="flex justify-between py-1 border-b border-[#F5F5F5]">
              <span className="text-[#52667D]">Masa izin:</span>
              <span className="font-mono text-[#2563EB]">60 hari</span>
            </div>
          </div>

          {threadsResult && (
            <div
              className={`p-3 rounded-lg text-xs flex items-start gap-2 ${
                threadsResult.status === "connected"
                  ? "bg-[#F0FDF4] border border-[#DCFCE7] text-[#166534]"
                  : threadsResult.status === "username_changed"
                  ? "bg-[#FFFBEB] border border-[#FEF3C7] text-[#B45309]"
                  : "bg-[#FEF2F2] border border-[#FEE2E2] text-[#991B1B]"
              }`}
            >
              {threadsResult.status === "connected" ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 text-[#16A34A] mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 text-[#D97706] mt-0.5" />
              )}
              <div className="flex-1 space-y-1">
                <p className="font-semibold">
                  {threadsResult.status === "connected"
                    ? `Tersambung ke @${threadsResult.username}`
                    : threadsResult.status === "username_changed"
                    ? "Nama akun berubah"
                    : "Threads belum tersambung"}
                </p>
                {threadsResult.error && <p className="leading-relaxed">{connectionHelp(threadsResult.status)}</p>}
                {threadsResult.status === "username_changed" && threadsResult.detectedUsername && (
                  <Button
                    type="button"
                    onClick={handleSyncThreadsUsername}
                    disabled={isSyncingThreads}
                    className="mt-2 h-7 px-2.5 text-xs bg-[#D97706] hover:bg-[#B45309] text-white"
                  >
                    {isSyncingThreads ? "Menyimpan..." : `Pakai @${threadsResult.detectedUsername}`}
                  </Button>
                )}
              </div>
            </div>
          )}

          {threadsRefreshMsg && (
            <div className="p-2.5 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg text-xs text-[#334155]">
              {threadsRefreshMsg}
            </div>
          )}

          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={handleTestThreads}
              disabled={isTestingThreads}
              className="flex-1 h-9 text-xs flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isTestingThreads ? "animate-spin" : ""}`} />
              {isTestingThreads ? "Memeriksa..." : "Periksa sambungan"}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={handleRefreshThreads}
              disabled={isRefreshingThreads}
              className="h-9 text-xs flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <ShieldCheck className={`w-3.5 h-3.5 ${isRefreshingThreads ? "animate-spin" : ""}`} />
              Perpanjang izin
            </Button>
          </div>
        </div>
      </div>

      {/* Dynamic Brand & Identity Settings */}
      <form onSubmit={handleSaveBrandSettings} className="glass-panel-strong rounded-3xl p-5 space-y-4">
        <div className="flex items-center justify-between pb-2 border-b border-white/60">
          <div className="flex items-center gap-2">
            <Palette className="w-4 h-4 text-[#2563EB]" />
            <h3 className="text-sm font-semibold text-[#182637]">Identitas Brand</h3>
          </div>
          {brandSuccess && (
            <span className="text-xs text-[#16A34A] font-medium flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" /> Tersimpan
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div>
            <label className="block text-[#182637] font-medium mb-1">Nama brand</label>
            <Input
              value={brandSettings.brand_name}
              onChange={(e) => setBrandSettings({ ...brandSettings, brand_name: e.target.value })}
              className="h-9 text-xs"
            />
          </div>
          <div>
            <label className="block text-[#182637] font-medium mb-1">Nama singkat</label>
            <Input
              value={brandSettings.short_brand_name}
              onChange={(e) => setBrandSettings({ ...brandSettings, short_brand_name: e.target.value })}
              className="h-9 text-xs"
            />
          </div>
          <div>
            <label className="block text-[#182637] font-medium mb-1">Tagline</label>
            <Input
              value={brandSettings.tagline}
              onChange={(e) => setBrandSettings({ ...brandSettings, tagline: e.target.value })}
              className="h-9 text-xs"
            />
          </div>
          <div>
            <label className="block text-[#182637] font-medium mb-1">Dikelola oleh</label>
            <Input
              value={brandSettings.managed_by}
              onChange={(e) => setBrandSettings({ ...brandSettings, managed_by: e.target.value })}
              className="h-9 text-xs"
            />
          </div>
          <div>
            <label className="block text-[#182637] font-medium mb-1">Nama akun Instagram</label>
            <Input
              value={brandSettings.instagram_username}
              onChange={(e) => setBrandSettings({ ...brandSettings, instagram_username: e.target.value })}
              className="h-9 text-xs"
            />
          </div>
          <div>
            <label className="block text-[#182637] font-medium mb-1">Link Instagram</label>
            <Input
              value={brandSettings.instagram_url}
              onChange={(e) => setBrandSettings({ ...brandSettings, instagram_url: e.target.value })}
              className="h-9 text-xs"
            />
          </div>
          <div>
            <label className="block text-[#182637] font-medium mb-1">Nama akun Threads</label>
            <Input
              value={brandSettings.threads_username}
              onChange={(e) => setBrandSettings({ ...brandSettings, threads_username: e.target.value })}
              className="h-9 text-xs"
            />
          </div>
          <div>
            <label className="block text-[#182637] font-medium mb-1">Link Threads</label>
            <Input
              value={brandSettings.threads_url}
              onChange={(e) => setBrandSettings({ ...brandSettings, threads_url: e.target.value })}
              className="h-9 text-xs"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-[#182637] font-medium mb-1">Tulisan di bawah halaman</label>
            <Input
              value={brandSettings.footer_text}
              onChange={(e) => setBrandSettings({ ...brandSettings, footer_text: e.target.value })}
              className="h-9 text-xs"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-[#182637] font-medium mb-1">Caption bawaan</label>
            <textarea
              value={brandSettings.default_caption}
              onChange={(e) => setBrandSettings({ ...brandSettings, default_caption: e.target.value })}
              rows={3}
              className="w-full p-2.5 text-xs bg-[#FFFFFF] border border-white/75 rounded-[10px] text-[#182637] focus:ring-1 focus:ring-[#2563EB]"
            />
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <Button
            type="submit"
            disabled={isSavingBrand}
            className="h-9 px-4 text-xs bg-[#2563EB] hover:bg-[#1D4ED8] text-[#FFFFFF] cursor-pointer"
          >
            {isSavingBrand ? "Menyimpan..." : "Simpan identitas"}
          </Button>
        </div>
      </form>

      {/* Multi-Platform Tayang Di Mana */}
      <form onSubmit={handleSavePreferences} className="glass-panel-strong rounded-3xl p-5 space-y-4">
        <div className="flex items-center justify-between pb-2 border-b border-white/60">
          <div className="flex items-center gap-2">
            <Send className="w-4 h-4 text-[#2563EB]" />
            <h3 className="text-sm font-semibold text-[#182637]">Tayang Di Mana</h3>
          </div>
          {saveSuccess && (
            <span className="text-xs text-[#16A34A] font-medium flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" /> Tersimpan
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          {/* Instagram Feed */}
          <div className="p-3 bg-white/60 border border-white/80 rounded-2xl space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[#182637]">Postingan Instagram</span>
              <input
                type="checkbox"
                checked={igFeed}
                onChange={(e) => setIgFeed(e.target.checked)}
                className="w-4 h-4 text-[#2563EB] rounded cursor-pointer"
              />
            </div>
            <p className="text-[11px] text-[#52667D]">
              Fess tayang sebagai gambar di feed.
            </p>
          </div>

          {/* Instagram Companion Story */}
          <div className="p-3 bg-white/60 border border-white/80 rounded-2xl space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[#182637]">Story Instagram</span>
              <input
                type="checkbox"
                checked={igStory && igFeed}
                disabled={!igFeed}
                onChange={(e) => setIgStory(e.target.checked)}
                className="w-4 h-4 text-[#2563EB] rounded cursor-pointer disabled:opacity-50"
              />
            </div>
            <p className="text-[11px] text-[#52667D]">
              Tayang setelah postingan Instagram berhasil.
            </p>
          </div>

          {/* Threads Main Post */}
          <div className="p-3 bg-white/60 border border-white/80 rounded-2xl space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[#182637]">Postingan Threads</span>
              <input
                type="checkbox"
                checked={threadsEnabled}
                onChange={(e) => setThreadsEnabled(e.target.checked)}
                className="w-4 h-4 text-[#2563EB] rounded cursor-pointer"
              />
            </div>
            <p className="text-[11px] text-[#52667D]">
              Isi slide 1 tayang sebagai tulisan.
            </p>
          </div>

          {/* Threads Continuation Reply */}
          <div className="p-3 bg-white/60 border border-white/80 rounded-2xl space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[#182637]">Balasan Threads untuk slide 2</span>
              <input
                type="checkbox"
                checked={threadsReply && threadsEnabled}
                disabled={!threadsEnabled}
                onChange={(e) => setThreadsReply(e.target.checked)}
                className="w-4 h-4 text-[#2563EB] rounded cursor-pointer disabled:opacity-50"
              />
            </div>
            <p className="text-[11px] text-[#52667D]">
              Isi slide 2 jadi balasan slide 1.
            </p>
          </div>
        </div>

        {/* Threads Text Options */}
        <div className="pt-2 border-t border-white/60 space-y-3 text-xs">
          <div>
            <h4 className="font-medium text-[#182637]">Tulisan di Threads</h4>
            <p className="text-[11px] text-[#52667D] mt-0.5">
              Kalau dikosongkan, hanya isi fess yang tayang.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[#52667D] mb-1">Tulisan pembuka</label>
              <Input
                value={threadsPrefix}
                onChange={(e) => setThreadsPrefix(e.target.value)}
                placeholder="Boleh kosong"
                className="h-8 text-xs"
              />
            </div>
            <div>
              <label className="block text-[#52667D] mb-1">Tulisan penutup atau hashtag</label>
              <Input
                value={threadsSuffix}
                onChange={(e) => setThreadsSuffix(e.target.value)}
                placeholder="Contoh: #KampungInggris"
                className="h-8 text-xs"
              />
            </div>
          </div>
          <div className="flex items-center gap-2 pt-1">
            <input
              type="checkbox"
              id="threadsShowRef"
              checked={threadsShowRefCode}
              onChange={(e) => setThreadsShowRefCode(e.target.checked)}
              className="w-4 h-4 text-[#2563EB] rounded cursor-pointer"
            />
            <label htmlFor="threadsShowRef" className="text-[#182637] cursor-pointer">
              Tampilkan kode fess, contoh #KI-ABC123
            </label>
          </div>

          {/* Contoh hasil di Threads Box */}
          {(() => {
            const sampleSingleSub = {
              public_code: "KI-DEMO1",
              message: "Halo semuanya! Mau tanya rekomendasi camp di Pare yang lingkungannya asik buat belajar IELTS dari nol? Makasih banyak sebelumnya!",
            };
            const sampleMultiSub = {
              public_code: "KI-DEMO2",
              message: "Mau cerita sedikit pengalaman 3 bulan di Pare. Awalnya takut banget gak bisa ngomong bahasa Inggris dan selalu malu tiap mau ngomong di kelas...",
            };
            const sampleMultiSlides = [
              { slide_order: 1, message: sampleMultiSub.message },
              { slide_order: 2, message: "Tapi setelah minggu kedua tutornya suportif banget dan teman-teman camp saling semangatin. Buat kalian yang masih ragu, gas aja ke Pare!" },
            ];

            const preview = formatThreadsPayload({
              submission: livePreviewTab === "single" ? sampleSingleSub : sampleMultiSub,
              slides: livePreviewTab === "single" ? null : sampleMultiSlides,
              settings: {
                threadsPrefix,
                threadsSuffix,
                threadsShowRefCode,
              },
            });

            return (
              <div className="p-3.5 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl space-y-3 mt-2">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="font-semibold text-[#0F172A] text-xs">Contoh hasil di Threads</span>
                  </div>
                  <div className="flex items-center gap-1 bg-[#E2E8F0] p-0.5 rounded text-[11px]">
                    <button
                      type="button"
                      onClick={() => setLivePreviewTab("single")}
                      className={`px-2 py-0.5 rounded transition-all cursor-pointer ${
                        livePreviewTab === "single"
                          ? "bg-white font-medium text-[#0F172A] shadow-sm"
                          : "text-[#64748B] hover:text-[#0F172A]"
                      }`}
                    >
                      1 slide
                    </button>
                    <button
                      type="button"
                      onClick={() => setLivePreviewTab("multi")}
                      className={`px-2 py-0.5 rounded transition-all cursor-pointer ${
                        livePreviewTab === "multi"
                          ? "bg-white font-medium text-[#0F172A] shadow-sm"
                          : "text-[#64748B] hover:text-[#0F172A]"
                      }`}
                    >
                      2 slide
                    </button>
                  </div>
                </div>

                {/* Root post */}
                <div className="p-2.5 bg-white border border-[#E2E8F0] rounded-lg space-y-1">
                  <div className="flex items-center justify-between text-[10px] text-[#64748B]">
                    <span className="font-medium text-[#2563EB] flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#2563EB]" />
                      Postingan
                    </span>
                    <span className="font-mono">{preview.rootPost.charCount} / 500 huruf</span>
                  </div>
                  <p className="whitespace-pre-wrap font-sans text-xs text-[#0F172A] leading-relaxed">
                    {preview.rootPost.text}
                  </p>
                </div>

                {/* Reply post if two-slide */}
                {preview.replyPost && (
                  <div className="p-2.5 bg-white border border-[#E2E8F0] rounded-lg space-y-1">
                    <div className="flex items-center justify-between text-[10px] text-[#64748B]">
                      <span className="font-medium text-[#059669] flex items-center gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#059669]" />
                        Balasan
                      </span>
                      <span className="font-mono">{preview.replyPost.charCount} / 500 huruf</span>
                    </div>
                    <p className="whitespace-pre-wrap font-sans text-xs text-[#0F172A] leading-relaxed">
                      {preview.replyPost.text}
                    </p>
                  </div>
                )}
              </div>
            );
          })()}
        </div>

        <div className="flex justify-end pt-2">
          <Button
            type="submit"
            disabled={isSavingSettings}
            className="h-9 px-4 text-xs bg-[#2563EB] hover:bg-[#1D4ED8] text-[#FFFFFF] cursor-pointer"
          >
            {isSavingSettings ? "Menyimpan..." : "Simpan pilihan"}
          </Button>
        </div>
      </form>
    </div>
  );
}
