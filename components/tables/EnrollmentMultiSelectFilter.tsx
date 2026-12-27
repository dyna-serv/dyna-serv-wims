"use client";

import { useMemo, useState } from "react";

export type EnrollmentFilterOption = { value: string; label: string };

export function EnrollmentMultiSelectFilter({
  label,
  options,
  selected,
  onChange,
  searchable = false,
}: {
  label: string;
  options: EnrollmentFilterOption[];
  selected: string[];
  onChange: (selected: string[]) => void;
  searchable?: boolean;
}) {
  const [query, setQuery] = useState("");
  const filteredOptions = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase();
    return normalized
      ? options.filter((option) => option.label.toLocaleLowerCase().includes(normalized))
      : options;
  }, [options, query]);

  return (
    <fieldset className="min-w-0">
      <legend className="mb-2 font-label text-sm font-semibold text-on-surface">{label}</legend>
      {searchable && (
        <label className="mb-2 block">
          <span className="sr-only">Search {label.toLocaleLowerCase()}</span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={`Search ${label.toLocaleLowerCase()}...`}
            className="min-h-11 w-full rounded-lg border border-border bg-surface px-3 text-sm text-on-surface placeholder:text-text-secondary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary"
          />
        </label>
      )}
      <div className="max-h-60 space-y-1 overflow-y-auto overscroll-contain">
        {filteredOptions.map((option) => {
          const checked = selected.includes(option.value);
          return (
            <label key={option.value} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-sm text-on-surface hover:bg-surface-variant focus-within:ring-2 focus-within:ring-primary">
              <input
                type="checkbox"
                checked={checked}
                onChange={() => onChange(checked
                  ? selected.filter((value) => value !== option.value)
                  : [...selected, option.value])}
                className="size-4 shrink-0 accent-brand-navy"
              />
              <span className="min-w-0 break-words">{option.label}</span>
            </label>
          );
        })}
        {filteredOptions.length === 0 && <p className="px-2.5 py-3 text-sm text-text-secondary">No matching options.</p>}
      </div>
    </fieldset>
  );
}
