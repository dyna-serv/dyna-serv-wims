import { useId } from "react";
import type { ReactNode } from "react";

export function ChartFrame({
  title,
  description,
  children,
  legend,
  action,
  className = "",
}: {
  title: string;
  description: string;
  children: ReactNode;
  legend?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  const id = useId();
  const titleId = `analytics-chart-${id}-title`;
  const descriptionId = `${titleId}-description`;

  return (
    <section
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      className={`min-w-0 rounded-2xl border border-border bg-surface p-4 shadow-elevation-1 sm:p-6 ${className}`}
      data-component="analytics-chart-frame"
    >
      <header className="mb-4 flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id={titleId} className="font-heading text-lg font-semibold leading-6 text-text-primary sm:text-xl">
            {title}
          </h2>
          <p id={descriptionId} className="mt-1 max-w-prose font-body text-sm leading-5 text-text-secondary">
            {description}
          </p>
        </div>
        {action}
      </header>
      {legend && <div className="mb-3">{legend}</div>}
      <div className="min-w-0">{children}</div>
    </section>
  );
}
