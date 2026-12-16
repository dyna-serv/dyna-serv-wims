import React from "react";
import {
  AlertCircle,
  AlertTriangle,
  XCircle,
  CheckCircle2,
  Info,
  X,
  ArrowRight,
} from "@/components/ui/icons";

export type AlertVariant = "error" | "warning" | "success" | "info";

export interface AlertProps {
  variant?: AlertVariant;
  /** 1. What happened */
  title: string;
  /** 2. Why it failed / Additional context */
  description?: React.ReactNode;
  /** 3. Next action / Recovery CTA */
  actionLabel?: string;
  onAction?: () => void;
  actionHref?: string;
  onDismiss?: () => void;
  surface?: "office" | "floor";
  className?: string;
  children?: React.ReactNode;
}

const variantConfig: Record<
  AlertVariant,
  {
    icon: typeof AlertCircle;
    officeBorder: string;
    officeBg: string;
    officeText: string;
    officeTitle: string;
    iconColor: string;
    floorIconColor: string;
  }
> = {
  error: {
    icon: AlertCircle,
    officeBorder: "border-red-200",
    officeBg: "bg-red-50/90",
    officeText: "text-red-700",
    officeTitle: "text-red-900",
    iconColor: "text-error",
    floorIconColor: "text-error",
  },
  warning: {
    icon: AlertTriangle,
    officeBorder: "border-amber-200",
    officeBg: "bg-amber-50/90",
    officeText: "text-amber-800",
    officeTitle: "text-amber-950",
    iconColor: "text-warning",
    floorIconColor: "text-status-warning-strong",
  },
  success: {
    icon: CheckCircle2,
    officeBorder: "border-emerald-200",
    officeBg: "bg-emerald-50/90",
    officeText: "text-emerald-800",
    officeTitle: "text-emerald-950",
    iconColor: "text-success",
    floorIconColor: "text-status-success-strong",
  },
  info: {
    icon: Info,
    officeBorder: "border-blue-200",
    officeBg: "bg-blue-50/90",
    officeText: "text-blue-800",
    officeTitle: "text-blue-950",
    iconColor: "text-primary",
    floorIconColor: "text-primary",
  },
};

export function Alert({
  variant = "info",
  title,
  description,
  actionLabel,
  onAction,
  actionHref,
  onDismiss,
  surface = "office",
  className = "",
  children,
}: AlertProps) {
  const config = variantConfig[variant];
  const Icon = surface === "floor" && variant === "error" ? XCircle : config.icon;
  const isFloor = surface === "floor";

  const surfaceStyles = isFloor
    ? "bg-surface border-2 border-text-secondary text-text-primary"
    : `${config.officeBg} ${config.officeBorder} border ${config.officeText}`;

  return (
    <div
      data-ui-tone={isFloor ? undefined : variant}
      role={isFloor && variant !== "error" ? "status" : "alert"}
      data-surface={isFloor ? "floor" : undefined}
      className={`relative flex items-start gap-3.5 p-4 ${isFloor ? "rounded-2xl" : "rounded-xl"} ${surfaceStyles} ${className}`}
    >
      <div className="shrink-0 mt-0.5">
        <Icon
          className={`w-5 h-5 ${isFloor ? config.floorIconColor : config.iconColor}`}
          aria-hidden="true"
        />
      </div>

      <div className="flex-1 min-w-0">
        {/* Slice 6: the office title was `text-sm` (14px) — a heading below
            the scale's smallest heading step — and now takes the 18px
            subgroup step. The floor title keeps the 16px `body-md` contract
            an earlier slice pinned for this component. */}
        <h4
          className={`font-heading ${
            // `body-md` is a body token and carries no weight, so the floor
            // title keeps an explicit one; `subgroup-title` bakes 600 in.
            isFloor
              ? "text-body-md font-bold text-text-primary"
              : `text-subgroup-title ${config.officeTitle}`
          }`}
        >
          {title}
        </h4>

        {(description || children) && (
          <div
            className={`font-body ${isFloor ? "text-body-md" : "text-xs"} mt-1 leading-relaxed ${
              isFloor ? "text-text-primary" : "text-inherit opacity-90"
            }`}
          >
            {description}
            {children}
          </div>
        )}

        {/* 3. Next Action / Recovery */}
        {(actionLabel && (onAction || actionHref)) && (
          <div className="mt-2.5">
            {actionHref ? (
              <a
                href={actionHref}
                className={`inline-flex items-center gap-1.5 font-label font-bold uppercase tracking-wider underline ${isFloor ? "min-h-14 text-body-md active:opacity-80 motion-reduce:active:opacity-100 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2" : "text-xs hover:opacity-80 transition-opacity"} ${
                  isFloor ? "text-text-primary" : config.officeTitle
                }`}
              >
                {actionLabel}
                <ArrowRight aria-hidden="true" className="w-3.5 h-3.5" />
              </a>
            ) : (
              <button
                type="button"
                onClick={onAction}
                className={`inline-flex items-center gap-1.5 font-label font-bold uppercase tracking-wider underline ${isFloor ? "min-h-14 text-body-md active:opacity-80 motion-reduce:active:opacity-100 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2" : "text-xs hover:opacity-80 transition-opacity"} ${
                  isFloor ? "text-text-primary" : config.officeTitle
                }`}
              >
                {actionLabel}
                <ArrowRight aria-hidden="true" className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}
      </div>

      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className={`p-1 rounded-md transition-colors ${
            isFloor
              ? "flex min-h-14 min-w-14 items-center justify-center text-text-primary active:bg-background focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
              : "text-text-secondary hover:text-text-primary hover:bg-black/5"
          }`}
          aria-label="Dismiss alert"
        >
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}
