"use client";

import React, { forwardRef, useState } from "react";
import type { InputHTMLAttributes } from "react";
import { Search } from "@/components/ui/icons";
import {
  AutosuggestSearchInput,
  type SearchSuggestion,
} from "./AutosuggestSearchInput";

export interface SearchInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "size" | "type"> {
  onSearch?: (value: string) => void;
  onClear?: () => void;
  shortcutHint?: string;
  sizeVariant?: "sm" | "md" | "lg";
  surface?: "office" | "floor";
  suggestions?: readonly SearchSuggestion[];
  onSuggestionSelect?: (suggestion: SearchSuggestion) => void;
  suggestionsLoading?: boolean;
  suggestionsUnavailable?: boolean;
  suggestionsLabel?: string;
  emptySuggestionsText?: string;
}

const sizeStyles = {
  sm: "h-8 pl-8 pr-8 text-xs",
  md: "h-10 pl-9 pr-9 text-sm",
  lg: "h-12 pl-11 pr-11 text-base",
};

const iconSizes = {
  sm: "w-3.5 h-3.5",
  md: "w-4 h-4",
  lg: "w-5 h-5",
};

export const SearchInput = forwardRef<HTMLInputElement, SearchInputProps>(
  (
    {
      onSearch,
      onClear,
      shortcutHint,
      sizeVariant = "md",
      surface = "office",
      className = "",
      value,
      onChange,
      placeholder = "Search...",
      ...props
    },
    ref
  ) => {
    const [internalVal, setInternalVal] = useState("");
    const isControlled = value !== undefined;
    const currentVal = isControlled ? String(value) : internalVal;
    const isFloor = surface === "floor";

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      if (!isControlled) {
        setInternalVal(e.target.value);
      }
      if (onChange) onChange(e);
      if (onSearch) onSearch(e.target.value);
    };

    const handleClear = () => {
      if (!isControlled) {
        setInternalVal("");
      }
      if (onClear) onClear();
      if (onSearch) onSearch("");
    };

    const baseInputStyles = isFloor
      ? "bg-white/15 border-white/20 text-white placeholder:text-white/40 focus:border-white focus:ring-white/30"
      : "bg-surface border-border text-text-primary placeholder:text-text-secondary/60 focus:border-primary focus:ring-primary/20";

    return (
      <AutosuggestSearchInput
        {...props}
        inputRef={ref}
        value={currentVal}
        onChange={handleChange}
        onClear={handleClear}
        onSearch={onSearch}
        placeholder={placeholder}
        surface={surface}
        searchIcon={<Search className={iconSizes[sizeVariant]} />}
        clearLabel="Clear search"
        containerClassName="w-full"
        inputClassName={`w-full rounded-xl border pl-10 pr-10 font-body transition-all duration-150 outline-hidden focus:ring-2 disabled:opacity-50 ${sizeStyles[sizeVariant]} ${isFloor ? "min-h-14" : "min-h-11"} ${baseInputStyles} ${className}`}
        endAdornment={!currentVal && shortcutHint ? (
          <kbd className={`hidden sm:inline-flex items-center px-1.5 py-0.5 text-[10px] font-mono font-semibold rounded border ${isFloor ? "bg-white/10 border-white/20 text-white/70" : "bg-slate-50 border-slate-200 text-slate-500"}`}>
            {shortcutHint}
          </kbd>
        ) : undefined}
      />
    );
  },
);

SearchInput.displayName = "SearchInput";
