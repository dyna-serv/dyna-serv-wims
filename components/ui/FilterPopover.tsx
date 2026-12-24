"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Filter, X } from "@/components/ui/icons";

export function FilterPopover({
  children,
  activeCount = 0,
  onClear,
  label = "Filters",
  mobileDrawer = false,
  showApplyActions = false,
  onApply,
  onCancel,
  onOpenChange,
}: {
  children: ReactNode;
  activeCount?: number;
  onClear?: () => void;
  label?: string;
  mobileDrawer?: boolean;
  showApplyActions?: boolean;
  onApply?: () => void;
  onCancel?: () => void;
  onOpenChange?: (open: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{ top: number; left: number; drawer?: boolean } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const close = useCallback(() => {
    setOpen(false);
    onOpenChange?.(false);
  }, [onOpenChange]);
  const cancel = useCallback(() => {
    if (showApplyActions) onCancel?.();
    close();
  }, [showApplyActions, onCancel, close]);
  const apply = useCallback(() => {
    onApply?.();
    close();
  }, [onApply, close]);

  useEffect(() => {
    if (!open) return;
    const place = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      if (mobileDrawer && window.innerWidth < 640) {
        setPosition({ top: 0, left: 0, drawer: true });
        return;
      }
      const width = Math.min(440, window.innerWidth - 24);
      const margin = 12;
      setPosition({
        top: Math.min(rect.bottom + 8, Math.max(margin, window.innerHeight - 520)),
        left: Math.max(margin, Math.min(rect.right - width, window.innerWidth - width - margin)),
      });
    };
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!panelRef.current?.contains(target) && !triggerRef.current?.contains(target)) cancel();
    };
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        cancel();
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
  }, [open, mobileDrawer, cancel]);

  return <>
    <button ref={triggerRef} type="button" aria-expanded={open} aria-haspopup="dialog" aria-label={activeCount ? `${label}, ${activeCount} active` : label} onClick={() => {
      if (open) cancel();
      else {
        onOpenChange?.(true);
        setOpen(true);
      }
    }} className={`inline-flex min-h-11 shrink-0 items-center gap-2 rounded-lg border px-3 font-label text-sm font-semibold transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary ${activeCount ? "border-brand-navy/30 bg-brand-navy/5 text-brand-navy" : "border-border bg-surface text-text-secondary hover:text-on-surface"}`}>
      <Filter size={16} aria-hidden="true" />{label}
      {activeCount > 0 && <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-primary px-1.5 py-0.5 text-xs font-bold text-white">{activeCount}</span>}
    </button>
    {open && position && typeof document !== "undefined" && createPortal(
      <div className={position.drawer ? "fixed inset-0 z-(--z-modal) bg-slate-950/35" : "contents"}>
      <div ref={panelRef} role="dialog" aria-modal={position.drawer || undefined} aria-label={label} onPointerDown={(event) => event.stopPropagation()} className={position.drawer
        ? "fixed inset-x-0 bottom-0 z-(--z-modal) max-h-[85dvh] overflow-y-auto overscroll-contain rounded-t-2xl border border-border bg-surface p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-elevation-3 animate-in slide-in-from-bottom-4 duration-150"
        : "fixed z-(--z-menu) max-h-[min(80dvh,34rem)] w-[min(27.5rem,calc(100vw-1.5rem))] overflow-y-auto overscroll-contain rounded-xl border border-border bg-surface p-3 shadow-elevation-3 animate-in fade-in duration-150"} style={position.drawer ? undefined : { top: position.top, left: position.left }}>
        <div className="mb-3 flex items-center justify-between gap-3 border-b border-border pb-3">
          <h2 className="font-heading text-body-md font-semibold text-on-surface">{label}</h2>
          <div className="flex shrink-0 items-center gap-2">
            {activeCount > 0 && onClear && <button type="button" onClick={onClear} className="min-h-12 rounded-md px-3 text-body-md font-semibold text-text-secondary underline underline-offset-2 hover:text-on-surface">Clear all</button>}
            <button type="button" aria-label={`Close ${label.toLowerCase()}`} onClick={cancel} className="inline-flex size-9 items-center justify-center rounded-md text-text-secondary hover:bg-background hover:text-on-surface focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary"><X size={16} /></button>
          </div>
        </div>
        {children}
        {showApplyActions && <div className="sticky bottom-0 mt-4 flex justify-end gap-2 border-t border-border bg-surface pt-3">
          <button type="button" onClick={cancel} className="inline-flex min-h-9 items-center rounded-md border border-border bg-surface px-3 text-xs font-semibold text-text-secondary hover:bg-background focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary">Cancel</button>
          <button type="button" onClick={apply} className="inline-flex min-h-9 items-center rounded-md bg-brand-navy px-3 text-xs font-semibold text-white hover:bg-brand-navy/90 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2">Apply</button>
        </div>}
      </div>
      </div>,
      document.body,
    )}
  </>;
}
