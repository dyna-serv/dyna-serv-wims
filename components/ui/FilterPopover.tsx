"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Filter, X } from "@/components/ui/icons";

export function FilterPopover({
  children,
  activeCount = 0,
  onClear,
  label = "Filters",
}: {
  children: ReactNode;
  activeCount?: number;
  onClear?: () => void;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const place = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const width = Math.min(440, window.innerWidth - 24);
      setPosition({
        top: Math.min(rect.bottom + 8, Math.max(12, window.innerHeight - 520)),
        left: Math.max(12, Math.min(rect.right - width, window.innerWidth - width - 12)),
      });
    };
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!panelRef.current?.contains(target) && !triggerRef.current?.contains(target)) setOpen(false);
    };
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    place();
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", keydown);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", keydown);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open]);

  return <>
    <button ref={triggerRef} type="button" aria-expanded={open} aria-haspopup="dialog" aria-label={activeCount ? `${label}, ${activeCount} active` : label} onClick={() => setOpen((value) => !value)} className={`inline-flex min-h-14 shrink-0 items-center gap-2 rounded-lg border px-3 font-label text-label-sm font-semibold transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary ${activeCount ? "border-primary bg-primary/5 text-on-surface" : "border-border bg-surface text-text-secondary hover:text-on-surface"}`}>
      <Filter size={16} aria-hidden="true" />{label}
      {activeCount > 0 && <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-primary px-1.5 py-0.5 text-xs font-bold text-white">{activeCount}</span>}
    </button>
    {open && position && typeof document !== "undefined" && createPortal(
      <div ref={panelRef} role="dialog" aria-label={label} className="fixed z-(--z-menu) max-h-[min(80dvh,34rem)] w-[min(27.5rem,calc(100vw-1.5rem))] overflow-y-auto rounded-xl border border-border bg-surface p-4 shadow-elevation-3" style={{ top: position.top, left: position.left }}>
        <div className="mb-3 flex items-center justify-between gap-3 border-b border-border pb-3">
          <h2 className="font-heading text-body-md font-semibold text-on-surface">{label}</h2>
          <div className="flex shrink-0 items-center gap-2">
            {activeCount > 0 && onClear && <button type="button" onClick={onClear} className="min-h-12 rounded-md px-3 text-body-md font-semibold text-text-secondary underline underline-offset-2 hover:text-on-surface">Clear all</button>}
            <button type="button" aria-label={`Close ${label.toLowerCase()}`} onClick={() => setOpen(false)} className="inline-flex size-14 items-center justify-center rounded-md text-text-secondary hover:bg-background hover:text-on-surface focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary"><X size={18} /></button>
          </div>
        </div>
        {children}
      </div>,
      document.body,
    )}
  </>;
}
