/** Shared office tab treatment: square edges, clear underline, readable labels. */
export const tabListClassName =
  "flex min-w-0 items-end gap-0 overflow-x-auto border-b border-outline-variant/40";

export function tabTriggerClassName(active: boolean, extra = ""): string {
  return [
    "inline-flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-none border-b-2 px-4 py-2 font-label text-label font-medium transition-colors",
    "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-50",
    active
      ? "border-primary text-on-surface font-semibold"
      : "border-transparent text-text-secondary hover:text-on-surface",
    extra,
  ].filter(Boolean).join(" ");
}
