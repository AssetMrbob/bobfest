import type { Metadata } from "next";
import { Header } from "@/components/public/header";
import { SubmissionForm } from "@/components/public/submission-form";
import { Footer } from "@/components/public/footer";

export const metadata: Metadata = {
  alternates: {
    canonical: "/",
  },
};

export default function HomePage() {
  return (
    <div className="liquid-bg-public min-h-dvh flex flex-col justify-center items-center px-3 sm:px-5 py-4 sm:py-8 pb-[max(1.5rem,env(safe-area-inset-bottom,1.5rem))]">
      {/* Unified Outer Master Container */}
      <div className="w-full max-w-[560px] mx-auto glass-master-container rounded-[30px] sm:rounded-[32px] p-3 sm:p-5 flex flex-col gap-4 sm:gap-5">
        <Header />

        <main className="w-full flex flex-col">
          {/* Friendly Editorial Hero inside Master Container */}
          <div className="mb-4 sm:mb-5 text-center px-2">
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#182637] mb-1.5 drop-shadow-[0_1px_1px_rgba(255,255,255,0.8)]">
              Tell ur untold story!
            </h1>
            <p className="text-sm sm:text-base font-medium text-[#52667D] tracking-tight">
              Cerita apa yang belum sempat kamu sampaikan?
            </p>
          </div>

          {/* Submission Form */}
          <SubmissionForm />
        </main>

        <Footer />
      </div>
    </div>
  );
}
