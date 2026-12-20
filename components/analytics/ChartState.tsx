import type { ReactNode } from "react";

export type ChartStateKind = "loading" | "empty" | "unavailable" | "error";

export function ChartState({
  kind,
  title,
  description,
  action,
}: {
  kind: ChartStateKind;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  const role = kind === "error" || kind === "unavailable" ? "alert" : "status";
  return (
    <div role={role} aria-live={role === "status" ? "polite" : undefined} data-chart-state={kind}
      className="mt-4 flex min-h-36 flex-col items-center justify-center gap-2 rounded-lg bg-surface-light-grey px-4 py-6 text-center">
      <p className="font-body text-sm font-semibold leading-5 text-text-primary">{title}</p>
      <p className="max-w-prose font-body text-sm leading-5 text-text-secondary">{description}</p>
      {action}
    </div>
  );
}
