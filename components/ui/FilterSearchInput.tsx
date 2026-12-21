"use client";

import type { InputHTMLAttributes, ReactNode } from "react";
import { AutosuggestSearchInput, type SearchSuggestion } from "./AutosuggestSearchInput";

export interface FilterSearchInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "size" | "type"> {
  onClear?: () => void;
  endAdornment?: ReactNode;
  suggestions?: readonly SearchSuggestion[];
  onSuggestionSelect?: (suggestion: SearchSuggestion) => void;
  suggestionsLoading?: boolean;
  suggestionsUnavailable?: boolean;
  suggestionsLabel?: string;
  emptySuggestionsText?: string;
}

/** Canonical 48px office search control with contextual autosuggestions. */
export function FilterSearchInput({
  onClear,
  endAdornment,
  className = "",
  value,
  placeholder = "Search",
  ...props
}: FilterSearchInputProps) {
  return (
    <AutosuggestSearchInput
      {...props}
      data-filter-control="true"
      value={value}
      onClear={onClear}
      placeholder={placeholder}
      clearLabel="Clear search"
      containerClassName="w-full"
      inputClassName={`min-h-12 h-12 w-full rounded-xl border border-border bg-surface pl-10 ${endAdornment ? "pr-20" : "pr-10"} font-body text-sm text-ellipsis text-text-primary shadow-none outline-hidden transition-colors placeholder:text-text-secondary/70 focus:border-primary focus:ring-2 focus:ring-primary/20 ${className}`}
      endAdornment={endAdornment}
    />
  );
}
