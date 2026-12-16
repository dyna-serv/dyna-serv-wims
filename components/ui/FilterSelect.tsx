"use client";

import type { SelectHTMLAttributes } from "react";
import { SearchableSelect } from "./SearchableSelect";
import type { SearchableSelectProps } from "./SearchableSelect";

export interface FilterSelectOption {
  value: string;
  label: string;
}

export interface FilterSelectProps
  extends Omit<SelectHTMLAttributes<HTMLSelectElement>, "value" | "onChange" | "multiple"> {
  label: string;
  value: string;
  options: FilterSelectOption[];
  onChange: (value: string) => void;
  className?: string;
  labelClassName?: string;
}

export function FilterSelect({
  label,
  value,
  options,
  onChange,
  className = "",
  labelClassName = "",
  ...props
}: FilterSelectProps) {
  return (
    <div data-ui="filter-select" className={`group inline-flex h-12 w-full min-w-0 max-w-full items-center gap-2.5 rounded-xl border border-border bg-surface px-3.5 transition-colors focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20 sm:w-auto sm:min-w-[220px] ${className}`}>
      <span className={`shrink-0 font-label text-xs font-bold uppercase tracking-[0.08em] text-text-secondary ${labelClassName}`}>
        {label}:
      </span>
      <SearchableSelect
        {...(props as unknown as SearchableSelectProps)}
        data-filter-control="true"
        aria-label={props["aria-label"] ?? label}
        value={value}
        onValueChange={onChange}
        options={options}
        surface="office"
        sizeVariant="md"
        placeholder={`Search ${label.toLowerCase()}`}
        wrapperClassName="min-w-0 flex-1"
        inputClassName="h-11 min-h-11 w-full min-w-0 truncate rounded-none! border-0! bg-transparent! pl-9! pr-20! font-body text-base font-semibold leading-5 text-text-primary shadow-none! outline-hidden focus:border-0! focus:ring-0! disabled:cursor-not-allowed disabled:opacity-60"
      />
    </div>
  );
}
