/** Shared presentation tokens for the Organization, Item, and Location CRUD surfaces. */
export const MASTER_DATA_PRIMARY_ACTION =
  "inline-flex min-h-11 items-center justify-center rounded-lg bg-brand-navy px-5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-brand-navy/90 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50";

export const MASTER_DATA_SECONDARY_ACTION =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-outline-variant bg-surface-white px-5 text-sm font-semibold text-on-surface shadow-xs transition-colors hover:bg-surface-variant focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy disabled:cursor-not-allowed disabled:opacity-50";

export const MASTER_DATA_DESTRUCTIVE_ACTION =
  "inline-flex min-h-11 items-center justify-center rounded-lg bg-brand-red px-5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-brand-red/90 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-red focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50";

export const MASTER_DATA_FORM_PANEL =
  "rounded-xl border border-outline-variant/50 bg-surface-white p-4 shadow-elevation-1 sm:p-6";

export const MASTER_DATA_FIELD =
  "mt-1 block min-h-11 w-full rounded-lg border border-outline-variant bg-surface-white px-3.5 font-body text-base leading-5 text-on-surface placeholder:text-text-grey focus:border-brand-navy focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy/30 disabled:cursor-not-allowed disabled:bg-surface-variant disabled:text-text-grey sm:text-sm";

export const MASTER_DATA_FORM_ACTION_ROW =
  "mt-5 flex flex-col-reverse gap-2 border-t border-outline-variant/50 bg-surface-white pt-3 pb-[max(env(safe-area-inset-bottom),0.75rem)] sm:flex-row sm:justify-end";

export const MASTER_DATA_STICKY_FORM_ACTION_ROW =
  "sticky bottom-0 z-10 -mx-4 mt-5 flex flex-col-reverse gap-2 border-t border-outline-variant/50 bg-surface-white px-4 pt-3 pb-[max(env(safe-area-inset-bottom),0.75rem)] shadow-[0_-8px_24px_-20px_rgba(0,0,0,0.35)] sm:-mx-6 sm:flex-row sm:justify-end sm:px-6";
