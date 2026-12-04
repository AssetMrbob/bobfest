import Link from "next/link";
import { InstagramIcon } from "@/components/ui/icons";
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

        <nav className="flex items-center">
          <a
            href={APP_CONFIG.instagramUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Instagram Kampung Inggris Fess"
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/60 hover:bg-white/90 text-xs font-semibold text-[#182637] border border-white/80 transition-colors"
          >
            <InstagramIcon className="w-4 h-4 text-[#2563EB]" />
            <span className="hidden sm:inline">@{APP_CONFIG.instagramHandle}</span>
          </a>
        </nav>
      </div>
    </header>
  );
}
