"use client";

import { Tooltip } from "@/components/ui/Tooltip";
import { Info } from "@/components/ui/icons";

/** A discoverable, keyboard-focusable definition for office business terms. */
export function BusinessTermHelp({
  term,
  content,
  compact = false,
  className = "",
}: {
  term: string;
  content: string;
  /** Use beside an existing visible label instead of repeating it. */
  compact?: boolean;
  className?: string;
}) {
  return (
    <Tooltip content={content} className={`business-term-help shrink-0 ${className}`}>
      <button
        type="button"
        aria-label={`What does ${term} mean?`}
        className={`inline-flex min-h-11 items-center justify-center gap-1 rounded-full px-2 font-label text-label font-semibold text-text-secondary transition-colors hover:bg-brand-blue/5 hover:text-brand-blue focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue ${compact ? "size-11 px-0" : ""}`}
      >
        {!compact && <span>{term}</span>}
        <Info size={16} aria-hidden="true" />
      </button>
    </Tooltip>
  );
}
