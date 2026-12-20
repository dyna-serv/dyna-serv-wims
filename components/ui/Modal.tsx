"use client";

import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  Dialog,
  Heading,
  Modal as AriaModal,
  ModalOverlay,
  Text,
} from "react-aria-components";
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
  compactHeader?: boolean;
  children: ReactNode;
  className?: string;
}

const sizeStyles: Record<ModalSize, string> = {
  sm: "max-w-md",
  md: "max-w-lg",
  lg: "max-w-2xl",
  xl: "max-w-4xl",
  full: "h-[90dvh] max-w-[95vw]",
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
  compactHeader = false,
  children,
  className = "",
}: ModalProps) {
  const surfaceAnchorRef = useRef<HTMLSpanElement | null>(null);
  const [inheritedSurface, setInheritedSurface] = useState<"office" | "floor">("office");
  const activeSurface = surface ?? inheritedSurface;

  useEffect(() => {
    if (!isOpen || surface) return;
    setInheritedSurface(surfaceAnchorRef.current?.closest('[data-surface="floor"], [data-page-surface="floor"]') ? "floor" : "office");
  }, [isOpen, surface]);

  return (
    <>
    {isOpen && !surface && <span hidden ref={surfaceAnchorRef} />}
    <ModalOverlay
      isOpen={isOpen}
      onOpenChange={(open) => { if (!open) onClose(); }}
      isDismissable={closeOnBackdropClick}
      isKeyboardDismissDisabled={!closeOnEsc}
      className="fixed inset-0 z-(--z-modal) grid place-items-center overflow-y-auto bg-slate-900/60 p-4 motion-safe:animate-in motion-safe:fade-in duration-200"
    >
      <AriaModal
        data-surface={activeSurface}
        className={`flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-elevation-2 motion-safe:animate-in motion-safe:zoom-in-95 duration-150 ${sizeStyles[size]} ${className}`}
      >
        <Dialog
          aria-label={!title ? ariaLabel : undefined}
          data-surface={activeSurface}
          className="flex min-h-0 flex-1 flex-col outline-hidden"
        >
          {(title || description || showCloseButton) && (
            <div className={`flex items-start justify-between gap-3 border-b border-border/70 ${compactHeader ? "p-3" : "p-6 pb-4"}`}>
              <div className="min-w-0">
                {title && <Heading slot="title" className={`font-heading font-bold tracking-tight text-text-primary ${compactHeader ? "text-base" : "text-lg"}`}>{title}</Heading>}
                {description && <Text slot="description" className={`mt-1 font-body text-text-secondary ${compactHeader ? "text-xs" : activeSurface === "floor" ? "text-body-md" : "text-sm"}`}>{description}</Text>}
              </div>
              {showCloseButton && (
                <button
                  type="button"
                  onClick={onClose}
                  className={`flex shrink-0 items-center justify-center rounded-lg text-text-secondary hover:bg-slate-100 hover:text-text-primary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary ${activeSurface === "floor" ? "min-h-14 min-w-14" : "min-h-11 min-w-11"}`}
                  aria-label="Close modal"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              )}
            </div>
          )}
          {children}
        </Dialog>
      </AriaModal>
    </ModalOverlay>
    </>
  );
}

export function ModalBody({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`min-h-0 flex-1 overflow-y-auto p-6 font-body text-sm [[data-surface=floor]_&]:text-body-md ${className}`}>{children}</div>;
}

export function ModalFooter({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`mt-auto flex flex-wrap items-center justify-end gap-3 border-t border-border/70 bg-slate-50 p-4 sm:px-6 ${className}`}>{children}</div>;
}
