import Link from "next/link";
import { InstagramIcon, ThreadsIcon } from "@/components/ui/icons";
import { BrandLogo } from "@/components/ui/brand-logo";
import { APP_CONFIG } from "@/lib/constants";

export function Header() {
  return (
    <header className="w-full sticky top-0 z-30 pt-[max(0.85rem,env(safe-area-inset-top,0.85rem))] px-4 sm:px-5">
      <div className="max-w-[560px] mx-auto glass-pill rounded-full px-4 sm:px-5 h-14 flex items-center justify-between">
        <Link
          href="/"
          className="min-h-[44px] inline-flex items-center hover:opacity-90 transition-opacity"
        >
          <BrandLogo size="md" />
        </Link>

        <nav className="flex items-center gap-2" aria-label="Social media">
          <a
            href={APP_CONFIG.instagramUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Instagram Kampung Inggris Fess"
            title="Instagram"
            className="w-10 h-10 inline-flex items-center justify-center rounded-full bg-white/65 hover:bg-white/95 text-[#2563EB] border border-[#6482A0]/25 shadow-[inset_0_1px_1px_rgba(255,255,255,0.95),0_4px_10px_rgba(30,80,130,0.08)] transition-colors"
          >
            <InstagramIcon className="w-4 h-4" />
          </a>
          <a
            href={APP_CONFIG.threadsUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Threads Kampung Inggris Fess"
            title="Threads"
            className="w-10 h-10 inline-flex items-center justify-center rounded-full bg-white/65 hover:bg-white/95 text-[#182637] border border-[#6482A0]/25 shadow-[inset_0_1px_1px_rgba(255,255,255,0.95),0_4px_10px_rgba(30,80,130,0.08)] transition-colors"
          >
            <ThreadsIcon className="w-4 h-4" />
          </a>
        </nav>
      </div>
    </header>
  );
}
