"use client";

import { useEffect, useMemo, useState } from "react";

export type LocationOption = {
  id: string;
  label: string;
  detail?: string;
  capacity?: { occupied: number; maximum: number; remaining?: number };
  disabled?: boolean;
};

export function LocationCombobox({
  id,
  name,
  options = [],
  value,
  defaultValue = "",
  onChange,
  placeholder = "Search locations...",
  required = false,
  autoFocus = false,
  ariaDescribedBy,
}: {
  id: string;
  name?: string;
  options: LocationOption[];
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  placeholder?: string;
  required?: boolean;
  autoFocus?: boolean;
  ariaDescribedBy?: string;
}) {
  const [internalValue, setInternalValue] = useState(value ?? defaultValue);
  const selectedValue = value !== undefined ? value : internalValue;
  const selected = options.find((option) => option.id === selectedValue);
  const [query, setQuery] = useState(selected?.label ?? "");
  const [open, setOpen] = useState(false);
  const [isFocused, setIsFocused] = useState(false);

  // Synchronize query when controlled value or options change
  useEffect(() => {
    if (!isFocused) {
      setQuery(selected?.label ?? "");
    }
  }, [selectedValue, selected?.label, isFocused]);

  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    // If the input text matches the current selection exactly, show all options on focus
    if (!normalized || (selected && normalized === selected.label.trim().toLowerCase())) {
      return options.slice(0, 12);
    }
    return options
      .filter((option) => `${option.label} ${option.detail ?? ""}`.toLowerCase().includes(normalized))
      .slice(0, 12);
  }, [options, query, selected]);
  const selectedLabelPattern = selected
    ? `^(?:${Array.from(selected.label, (character) =>
        "\\^$.*+?()[]{}|".includes(character) ? `\\${character}` : character,
      ).join("")})$`
    : "(?!)";

  function choose(option: LocationOption) {
    if (value === undefined) setInternalValue(option.id);
    onChange?.(option.id);
    setQuery(option.label);
    setOpen(false);
  }

  return (
    <div className="relative">
      <input type="hidden" name={name} value={selectedValue} />
      <input
        id={id}
        type="search"
        role="combobox"
        value={query}
        required={required}
        pattern={name ? selectedLabelPattern : undefined}
        title={name ? "Scan or choose a location from the suggestions." : undefined}
        autoFocus={autoFocus}
        aria-describedby={ariaDescribedBy}
        aria-label={ariaLabel}
        aria-expanded={listVisible}
        aria-controls={listVisible ? `${id}-suggestions` : undefined}
        aria-activedescendant={listVisible && activeIndex >= 0 ? `${id}-option-${activeIndex}` : undefined}
        aria-autocomplete="list"
        autoComplete="off"
        placeholder={placeholder}
        onFocus={() => {
          setIsFocused(true);
          setOpen(true);
          setActiveIndex(-1);
          setScanMessage("");
        }}
        onChange={(event) => {
          const nextQuery = event.target.value;
          setQuery(nextQuery);
          setActiveIndex(-1);
          setScanMessage("");
          const stillMatchesSelection =
            Boolean(selected) &&
            nextQuery.trim().toLocaleLowerCase() ===
              selected!.label.trim().toLocaleLowerCase();
          if (!stillMatchesSelection) {
            if (value === undefined) setInternalValue("");
            onChange?.("");
          }
          setOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || !open) return;
          const scannedLabel = query.trim().toLocaleLowerCase();
          const exactMatch = options.find(
            (option) =>
              !option.disabled &&
              option.label.trim().toLocaleLowerCase() === scannedLabel,
          );
          if (exactMatch) {
            event.preventDefault();
            event.stopPropagation();
            choose(exactMatch);
          } else {
            // Barcode scanners commonly append Enter. Keep it from submitting
            // the form when a scanned label does not match a destination.
            event.preventDefault();
          }
        }}
        onBlur={() => {
          setIsFocused(false);
          window.setTimeout(() => {
            setOpen(false);
            setQuery(selected?.label ?? "");
          }, 200);
        }}
        className="h-14 w-full rounded-lg border-2 border-outline-variant bg-surface-white px-3 font-body text-body-md text-on-surface placeholder:text-text-grey focus:outline-hidden focus:ring-4 focus:ring-brand-navy"
        aria-controls={`${id}-suggestions`}
        aria-autocomplete="list"
      />
      {open && filtered.length > 0 && (
        <ul id={`${id}-suggestions`} role="listbox" className="absolute z-30 mt-1 max-h-64 w-full overflow-auto rounded-lg border border-outline-variant bg-surface-white py-1 shadow-elevation-3">
          {filtered.map((option) => {
            const occupied = Number(option.capacity?.occupied) || 0;
            const maximum = Number(option.capacity?.maximum) || 0;
            const remaining = Math.max(
              0,
              Number.isFinite(Number(option.capacity?.remaining))
                ? Number(option.capacity?.remaining)
                : maximum - occupied,
            );
            const hasValidCap = maximum > 0;
            const ratio = hasValidCap ? occupied / maximum : 0;
            const pct = Math.min(100, Math.max(0, ratio * 100));

            return (
              <li key={option.id || "empty"} role="option" aria-selected={option.id === selectedValue}>
                <button
                  type="button"
                  disabled={option.disabled}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => choose(option)}
                  className={`min-h-14 w-full px-3 py-3 text-left focus:outline-hidden ${option.id === selectedValue ? "bg-[#EEF3FF] font-bold" : ""} ${option.disabled ? "cursor-not-allowed bg-surface-light-grey text-text-grey opacity-60" : "hover:bg-surface-light-grey focus:bg-surface-light-grey"}`}
                >
                  <span className="block font-mono text-body-md text-on-surface">{option.label}</span>
                  {option.detail && <span className="block font-body text-body-md text-text-grey">{option.detail}</span>}
                  {option.capacity && (
                    <span className="mt-2 block" aria-label={`${remaining.toFixed(2)} CBM remaining; ${occupied.toFixed(2)} of ${maximum.toFixed(2)} CBM occupied`}>
                      <span className="mb-1 flex justify-between font-label text-mono-sm text-text-grey">
                        <span>Remaining</span>
                        <span>{remaining.toFixed(2)} / {maximum.toFixed(2)} CBM</span>
                      </span>
                      {hasValidCap && (
                        <span className="block h-2 overflow-hidden rounded-full bg-outline-variant/30">
                          <span
                            className={`block h-full rounded-full ${ratio >= 0.9 ? "bg-status-held" : ratio >= 0.75 ? "bg-status-pending" : "bg-status-available"}`}
                            style={{ width: `${pct}%` }}
                          />
                        </span>
                      )}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {open && query.trim() && filtered.length === 0 && (
        <p className="absolute z-30 mt-1 w-full rounded-lg border border-outline-variant bg-surface-white px-3 py-3 font-body text-body-md text-text-grey shadow-elevation-3">No matching locations</p>
      )}
    </div>
  );
}
