"use client";

import React, { useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "@/components/ui/icons";

export type ModalSize = "sm" | "md" | "lg" | "xl" | "full";

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  ariaLabel?: string;
  description?: string;
  surface?: "office" | "floor";
  size?: ModalSize;
  closeOnBackdropClick?: boolean;
  closeOnEsc?: boolean;
  showCloseButton?: boolean;
  children: React.ReactNode;
  className?: string;
}

const sizeStyles: Record<ModalSize, string> = {
  sm: "max-w-md",
  md: "max-w-lg",
  lg: "max-w-2xl",
  xl: "max-w-4xl",
  full: "max-w-[95vw] h-[90vh]",
};

export function Modal({
  isOpen,
  onClose,
  title,
  ariaLabel = "Dialog",
  description,
  surface,
  size = "md",
  closeOnBackdropClick = true,
  closeOnEsc = true,
  showCloseButton = true,
  children,
  className = "",
}: ModalProps) {
  const triggerRef = useRef<HTMLElement | null>(null);
  const surfaceAnchorRef = useRef<HTMLSpanElement | null>(null);
  const [inheritedSurface, setInheritedSurface] = useState<"office" | "floor">("office");
  const activeSurface = surface ?? inheritedSurface;

  return (
    <>
    {isOpen && <span hidden ref={surfaceAnchorRef} />}
    <Dialog.Root open={isOpen} onOpenChange={(open) => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-(--z-modal) bg-slate-900/60 motion-safe:animate-in motion-safe:fade-in duration-200" />
        <Dialog.Content
          data-surface={activeSurface}
          className={`fixed left-1/2 top-1/2 z-[calc(var(--z-modal)+1)] flex max-h-[90dvh] w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-elevation-2 motion-safe:animate-in motion-safe:zoom-in-95 duration-150 ${sizeStyles[size]} ${className}`}
          {...(!description ? { "aria-describedby": undefined } : {})}
          onOpenAutoFocus={() => {
            const active = document.activeElement;
            triggerRef.current = active instanceof HTMLElement ? active : null;
            setInheritedSurface(surfaceAnchorRef.current?.closest('[data-surface="floor"], [data-page-surface="floor"]') ? "floor" : "office");
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (triggerRef.current?.isConnected) triggerRef.current.focus();
          }}
          onEscapeKeyDown={(event) => { if (!closeOnEsc) event.preventDefault(); }}
          onPointerDownOutside={(event) => { if (!closeOnBackdropClick) event.preventDefault(); }}
        >
          {!title && <Dialog.Title className="sr-only">{ariaLabel}</Dialog.Title>}
          {(title || description || showCloseButton) && (
            <div className="flex items-start justify-between gap-4 border-b border-border/70 p-6 pb-4">
              <div className="min-w-0">
                {title && <Dialog.Title className="font-heading text-lg font-bold tracking-tight text-text-primary">{title}</Dialog.Title>}
                {description && <Dialog.Description className={`mt-1 font-body text-text-secondary ${activeSurface === "floor" ? "text-body-md" : "text-sm"}`}>{description}</Dialog.Description>}
              </div>
              {showCloseButton && (
                <Dialog.Close asChild>
                  <button type="button" className={`flex shrink-0 items-center justify-center rounded-lg text-text-secondary hover:bg-slate-100 hover:text-text-primary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary ${activeSurface === "floor" ? "min-h-14 min-w-14" : "min-h-11 min-w-11"}`} aria-label="Close modal">
                    <X className="h-5 w-5" aria-hidden="true" />
                  </button>
                </Dialog.Close>
              )}
            </div>
          )}
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
    </>
  );
}

export function ModalBody({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`min-h-0 flex-1 overflow-y-auto p-6 font-body text-sm [[data-surface=floor]_&]:text-body-md ${className}`}>{children}</div>;
}

export function ModalFooter({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`mt-auto flex flex-wrap items-center justify-end gap-3 border-t border-border/70 bg-slate-50 p-4 sm:px-6 ${className}`}>{children}</div>;
}
