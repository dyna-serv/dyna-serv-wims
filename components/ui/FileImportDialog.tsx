"use client";

import { useRef, useState, type DragEvent, type ReactNode } from "react";
import { FileSpreadsheet, Upload } from "@/components/ui/icons";
import { Modal, ModalBody, ModalFooter } from "@/components/ui/Modal";

type FileImportDialogProps = {
  triggerLabel: string;
  title: string;
  description: string;
  accept: string;
  fileTypes: string;
  onFile: (file: File) => void;
  disabled?: boolean;
  triggerClassName?: string;
  triggerIcon?: ReactNode;
};

/** Small centered chooser used by document and workbook import entry points. */
export function FileImportDialog({
  triggerLabel,
  title,
  description,
  accept,
  fileTypes,
  onFile,
  disabled = false,
  triggerClassName = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand-navy px-5 font-label text-sm font-bold text-white hover:bg-brand-navy/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy disabled:cursor-not-allowed disabled:opacity-50",
  triggerIcon,
}: FileImportDialogProps) {
  const [open, setOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  function chooseFile(file?: File) {
    if (!file) return;
    setOpen(false);
    onFile(file);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    chooseFile(event.dataTransfer.files?.[0]);
  }

  return <>
    <button type="button" disabled={disabled} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)} className={triggerClassName}>
      {triggerIcon ?? <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />}
      {triggerLabel}
    </button>
    <Modal isOpen={open} onClose={() => { setDragging(false); setOpen(false); }} title={title} description={description} size="sm" compactHeader surface="office" className="max-w-md">
      <ModalBody className="p-4 sm:p-5">
        <div
          onDragEnter={(event) => { event.preventDefault(); setDragging(true); }}
          onDragOver={(event) => event.preventDefault()}
          onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }}
          onDrop={handleDrop}
          className={`rounded-xl border-2 border-dashed px-4 py-6 text-center transition-colors ${dragging ? "border-brand-navy bg-blue-50" : "border-slate-300 bg-slate-50"}`}
        >
          <span className={`mx-auto flex h-10 w-10 items-center justify-center rounded-xl ${dragging ? "bg-brand-navy text-white" : "bg-white text-brand-navy"}`}>
            <Upload size={19} aria-hidden="true" />
          </span>
          <p className="mt-3 font-label text-sm font-bold text-brand-navy">{dragging ? "Drop file to select it" : "Drag and drop a file here"}</p>
          <p className="mt-1 text-xs text-slate-600">or choose a file from your device</p>
          <p className="mt-2 text-[11px] text-slate-500">{fileTypes}</p>
        </div>
        <input ref={inputRef} type="file" accept={accept} className="sr-only" onChange={(event) => {
          chooseFile(event.currentTarget.files?.[0]);
          event.currentTarget.value = "";
        }} />
      </ModalBody>
      <ModalFooter className="p-3 sm:px-4">
        <button type="button" onClick={() => setOpen(false)} className="min-h-10 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy">Cancel</button>
        <button type="button" onClick={() => inputRef.current?.click()} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-brand-navy px-4 text-sm font-semibold text-white hover:bg-brand-navy/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy">
          <Upload size={15} aria-hidden="true" /> Browse files
        </button>
      </ModalFooter>
    </Modal>
  </>;
}
