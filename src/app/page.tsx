import { Header } from "@/components/public/header";
import { SubmissionForm } from "@/components/public/submission-form";
import { Footer } from "@/components/public/footer";

export default function HomePage() {
  return (
    <div className="liquid-bg-public min-h-dvh flex flex-col">
      <Header />

      {/* Main Container - Shared max-w-[560px] floating Liquid Glass layout */}
      <main className="flex-1 flex flex-col justify-center items-center px-4 sm:px-5 pt-6 pb-8 w-full">
        <div className="w-full max-w-[560px] flex flex-col">
          {/* Friendly Editorial Hero */}
          <div className="mb-5 sm:mb-6 text-center">
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#182637] mb-1.5 drop-shadow-[0_1px_1px_rgba(255,255,255,0.8)]">
              Tell ur untold story!
            </h1>
            <p className="text-sm sm:text-base font-medium text-[#52667D] tracking-tight">
              Cerita apa yang belum sempat kamu sampaikan?
            </p>
          </div>

          {/* Submission Form */}
          <SubmissionForm />
        </div>
      </main>

      <Footer />
    </div>
  );
}
