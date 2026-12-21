"use client";

import { useEffect } from "react";
import { Download, FileText, X } from "@/components/ui/icons";

interface PdfPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  reportTitle: string;
  reportRefNumber: string;
  previewUrl: string;
  downloadUrl: string;
}

export function PdfPreviewModal({
  isOpen,
  onClose,
  reportTitle,
  reportRefNumber,
  previewUrl,
  downloadUrl,
}: PdfPreviewModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdf-preview-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-2 sm:p-4"
    >
      <section className="flex h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-xl bg-white shadow-xl">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <FileText size={20} aria-hidden="true" className="shrink-0 text-slate-600" />
            <div className="min-w-0">
              <h2 id="pdf-preview-title" className="truncate text-base font-semibold text-slate-900">
                {reportTitle}
              </h2>
              <p className="font-mono text-sm text-slate-600">{reportRefNumber}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <a
              href={downloadUrl}
              className="inline-flex min-h-10 items-center gap-2 rounded-md bg-slate-900 px-3 text-sm font-semibold text-white hover:bg-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-700"
            >
              <Download size={15} aria-hidden="true" />
              Download PDF
            </a>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close PDF preview"
              className="inline-flex h-10 w-10 items-center justify-center rounded-md text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-700"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>
        </header>
        <iframe
          title={`${reportTitle} PDF`}
          src={previewUrl}
          className="min-h-0 flex-1 bg-slate-100"
        />
      </section>
    </div>
  );
}
