// Shared floor button. Primary = 64px, secondary/destructive = 56px.
// Press feedback is `active:` only (never hover); reduced motion respected.
// Traceability: ui-ux-design-plan.md §3, §9.

"use client";

import { Loader2 } from "@/components/ui/icons";

export type FloorActionVariant = "primary" | "secondary" | "destructive";

export interface FloorActionButtonProps {
  variant?: FloorActionVariant;
  label: string;
  /** Shown instead of `label` while busy; falls back to `label`. */
  busyLabel?: string;
  onPress: () => void;
  disabled?: boolean;
  busy?: boolean;
  testId?: string;
}

const base =
  "flex w-full min-w-0 items-center justify-center gap-2 rounded-control px-4 text-center font-label text-body-md font-bold wrap-break-word transition-transform duration-0 active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:bg-border disabled:text-text-primary";

const variants: Record<FloorActionVariant, string> = {
  primary: "min-h-16 bg-primary text-surface-white active:bg-primary-hover",
  secondary: "min-h-14 border-2 border-primary bg-surface text-primary active:bg-background",
  destructive: "min-h-14 border-2 border-error bg-surface text-error active:bg-background",
};

export function FloorActionButton({
  variant = "primary",
  label,
  busyLabel,
  onPress,
  disabled,
  busy,
  testId,
}: FloorActionButtonProps) {
  const isPrimary = variant === "primary";
  return (
    <button
      type="button"
      data-testid={testId ?? (isPrimary ? "floor-primary-action" : `floor-${variant}-action`)}
      data-min-height-px={isPrimary ? "64" : "56"}
      onClick={onPress}
      disabled={disabled || busy}
      aria-disabled={disabled || busy ? true : undefined}
      aria-busy={busy ? true : undefined}
      className={`${base} ${variants[variant]}`}
    >
      {busy ? (
        <Loader2 aria-hidden="true" className="h-5 w-5 shrink-0 motion-safe:animate-spin" />
      ) : null}
      <span className="min-w-0 wrap-break-word">{busy ? (busyLabel ?? label) : label}</span>
    </button>
  );
}
