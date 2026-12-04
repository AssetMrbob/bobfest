import { TemplateEditorClient } from "@/components/admin/template-editor-client";
import { getCustomTemplates } from "@/app/admin/template-actions";
import { Suspense } from "react";
import Link from "next/link";

async function TemplatesContent() {
  const { templates, error } = await getCustomTemplates();

  if (error) {
    return (
      <div className="mx-auto max-w-lg py-16 px-4">
        <div className="glass-panel-strong rounded-3xl p-8 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-red-500/10 text-red-600">
            <span className="text-lg font-bold">!</span>
          </div>
          <div className="space-y-1.5">
            <h2 className="text-lg font-semibold text-[#182637]">Gagal Memuat Template</h2>
            <p className="text-sm text-[#52667D]">
              Terjadi kendala saat mengambil konfigurasi template dari database: {error}
            </p>
          </div>
          <div className="pt-2">
            <Link
              href="/admin/templates"
              className="glass-btn-primary inline-flex items-center justify-center rounded-full px-6 py-2.5 text-sm font-semibold text-white"
            >
              Muat Ulang Halaman
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return <TemplateEditorClient initialTemplates={templates} />;
}

export default function AdminTemplatesPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-3xl py-16 px-4">
          <div className="glass-panel rounded-3xl p-10 text-center text-sm font-medium text-[#52667D]">
            Memuat Template Studio...
          </div>
        </div>
      }
    >
      <TemplatesContent />
    </Suspense>
  );
}
