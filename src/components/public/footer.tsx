"use client";

import * as React from "react";
import { APP_CONFIG } from "@/lib/constants";
import { GuidelinesModal } from "./guidelines-modal";

export function Footer() {
  const [modalState, setModalState] = React.useState<"guidelines" | "privacy" | null>(null);

  return (
    <footer className="w-full px-4 sm:px-5 pb-[max(1.5rem,env(safe-area-inset-bottom,1.5rem))] pt-2 mt-auto">
      <div className="max-w-[560px] mx-auto glass-pill rounded-3xl px-4 py-3 flex flex-col items-center gap-1.5 text-xs text-[#52667D]">
        <div className="flex items-center gap-x-2 gap-y-1 flex-wrap justify-center">
          <button
            type="button"
            onClick={() => setModalState("guidelines")}
            className="min-h-[36px] inline-flex items-center px-1.5 text-xs font-medium text-[#52667D] hover:text-[#182637] transition-colors underline-offset-4 hover:underline cursor-pointer"
          >
            Guidelines
          </button>
          <span className="text-[#52667D]/40">·</span>
          <button
            type="button"
            onClick={() => setModalState("privacy")}
            className="min-h-[36px] inline-flex items-center px-1.5 text-xs font-medium text-[#52667D] hover:text-[#182637] transition-colors underline-offset-4 hover:underline cursor-pointer"
          >
            Privacy
          </button>
          <span className="text-[#52667D]/40">·</span>
          <a
            href={APP_CONFIG.instagramUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[36px] inline-flex items-center px-1.5 text-xs font-medium text-[#52667D] hover:text-[#182637] transition-colors underline-offset-4 hover:underline cursor-pointer"
          >
            Instagram
          </a>
          <span className="text-[#52667D]/40">·</span>
          <a
            href={APP_CONFIG.threadsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[36px] inline-flex items-center px-1.5 text-xs font-medium text-[#52667D] hover:text-[#182637] transition-colors underline-offset-4 hover:underline cursor-pointer"
          >
            Threads
          </a>
        </div>

        <p className="text-center text-[11px] text-[#52667D]/85">
          Managed by <span className="font-semibold text-[#182637]">Mr.BOB Kampung Inggris</span>
        </p>
      </div>

      <GuidelinesModal
        isOpen={modalState !== null}
        onClose={() => setModalState(null)}
        type={modalState || "guidelines"}
      />
    </footer>
  );
}
