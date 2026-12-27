"use client";

import { useEffect, useMemo, useRef, useState } from "react";

export type LocationOption = {
  id: string;
  label: string;
  detail?: string;
  capacity?: { occupied: number; maximum: number; remaining?: number };
  recommendationRank?: number;
  searchTerms?: string[];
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
  ariaLabel,
  compact = false,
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
  ariaLabel?: string;
  compact?: boolean;
}) {
  const [internalValue, setInternalValue] = useState(value ?? defaultValue);
  const selectedValue = value !== undefined ? value : internalValue;
  const selected = options.find((option) => option.id === selectedValue);
  const [query, setQuery] = useState(selected?.label ?? "");
  const [open, setOpen] = useState(false);
  const [showAllOnFocus, setShowAllOnFocus] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [scanMessage, setScanMessage] = useState("");
  const selectingOption = useRef(false);

  // Synchronize query when controlled value or options change
  useEffect(() => {
    if (!isFocused) {
      setQuery(selected?.label ?? "");
    }
  }, [selectedValue, selected?.label, isFocused]);

  const sortedOptions = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase();
    const matchRank = (option: LocationOption) => {
      if (!normalized) return 0;
      const candidates = [option.label, option.id, ...(option.searchTerms ?? [])].map((value) => value.toLocaleLowerCase());
      return candidates.some((value) => value === normalized) ? 0
        : candidates.some((value) => value.startsWith(normalized)) ? 1
          : candidates.some((value) => value.includes(normalized)) ? 2 : 3;
    };
    return [...options].sort((a, b) => Number(a.disabled) - Number(b.disabled) ||
      matchRank(a) - matchRank(b) || (a.recommendationRank ?? 1) - (b.recommendationRank ?? 1) ||
      a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: "base" }));
  }, [options, query]);

  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (showAllOnFocus || !normalized) return sortedOptions;
    return sortedOptions.filter((option) => [option.id, option.label, option.detail, ...(option.searchTerms ?? [])].filter(Boolean).join(" ").toLowerCase().includes(normalized));
  }, [sortedOptions, query, showAllOnFocus]);

  const selectedLabelPattern = selected
    ? `^(?:${Array.from(selected.label, (character) =>
        "\\^$.*+?()[]{}|".includes(character) ? `\\${character}` : character,
      ).join("")})$`
    : "(?!)";

  function choose(option: LocationOption) {
    if (option.disabled) return;
    selectingOption.current = false;
    if (value === undefined) setInternalValue(option.id);
    onChange?.(option.id);
    setQuery(option.label);
    setOpen(false);
    setShowAllOnFocus(false);
    setActiveIndex(-1);
    setScanMessage("");
  }

  const listVisible = open && filtered.length > 0;

  function moveActive(direction: 1 | -1) {
    const enabled = filtered.flatMap((option, index) => option.disabled ? [] : [index]);
    if (!enabled.length) return;
    const current = enabled.indexOf(activeIndex);
    const next = current < 0
      ? enabled[direction === 1 ? 0 : enabled.length - 1]
      : enabled[(current + direction + enabled.length) % enabled.length];
    setActiveIndex(next);
    document.getElementById(`${id}-option-${next}`)?.scrollIntoView?.({ block: "nearest" });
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
        pattern={required ? selectedLabelPattern : undefined}
        title={required ? "Choose an active location from the suggestions." : undefined}
        onInvalid={() => setScanMessage("Choose an active location from the suggestions before continuing.")}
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
          // Keep a previously selected location settled when the worker
          // focuses it to continue the placement form. Reopen suggestions on
          // input edits or ArrowDown so the menu cannot cover the primary
          // submit action while the saved choice is already valid.
          setOpen(!selected);
          setShowAllOnFocus(!selected);
          setActiveIndex(-1);
          setScanMessage("");
        }}
        onChange={(event) => {
          const nextQuery = event.target.value;
          setQuery(nextQuery);
          setShowAllOnFocus(false);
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
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            setOpen(true);
            setShowAllOnFocus(true);
            moveActive(event.key === "ArrowDown" ? 1 : -1);
            return;
          }
          if (event.key === "Escape" && open) {
            event.preventDefault();
            event.stopPropagation();
            setOpen(false);
            setShowAllOnFocus(false);
            setActiveIndex(-1);
            setScanMessage("");
            return;
          }
          if (event.key !== "Enter" || !open) return;
          const scannedLabel = query.trim().toLocaleLowerCase();
          const exactMatch = options.find(
            (option) =>
              !option.disabled &&
              option.label.trim().toLocaleLowerCase() === scannedLabel,
          );
          const activeOption = activeIndex >= 0 ? filtered[activeIndex] : undefined;
          if (exactMatch || activeOption) {
            event.preventDefault();
            event.stopPropagation();
            choose(exactMatch ?? activeOption!);
          } else {
            // Barcode scanners commonly append Enter. Keep it from submitting
            // the form when a scanned label does not match a destination.
            event.preventDefault();
            setScanMessage("");
          }
        }}
        onBlur={() => {
          setIsFocused(false);
          // Touch and pen taps can blur the input before the option click is
          // dispatched. Keep the suggestion mounted until that click selects it.
          if (selectingOption.current) return;
          setOpen(false);
          setShowAllOnFocus(false);
          setActiveIndex(-1);
          setScanMessage("");
          setQuery(selected?.label ?? "");
        }}
        className="box-border h-14 min-w-0 w-full rounded-lg border-2 border-outline-variant bg-surface-white px-3 font-body text-sm text-on-surface placeholder:text-text-grey focus:outline-hidden focus:ring-4 focus:ring-brand-navy sm:text-body-md"
      />
      {open && filtered.length > 0 && (
        <ul id={`${id}-suggestions`} role="listbox" aria-label="Location suggestions" className={`absolute inset-x-0 top-full z-50 mt-1 max-h-[min(18rem,40vh)] w-full overflow-x-hidden overflow-y-auto overscroll-contain rounded-lg border border-outline-variant bg-surface-white py-1 shadow-elevation-3 ${compact ? "max-h-44" : ""}`}>
          {filtered.map((option, index) => {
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
              <li
                  key={option.id || "empty"}
                  id={`${id}-option-${index}`}
                  role="option"
                  aria-selected={activeIndex >= 0 ? activeIndex === index : option.id === selectedValue}
                  aria-disabled={option.disabled || undefined}
                  onPointerDown={(event) => {
                    selectingOption.current = !option.disabled;
                    // Preserve the input focus for mouse users. Touch and pen
                    // may blur it; the ref above keeps the option available.
                    if (!option.disabled && event.pointerType === "mouse") event.preventDefault();
                  }}
                  onPointerCancel={() => { selectingOption.current = false; }}
                  onClick={() => choose(option)}
                  className={`min-h-14 w-full cursor-pointer px-3 py-3 text-left ${activeIndex === index ? "bg-primary/10 ring-2 ring-inset ring-primary" : ""} ${option.id === selectedValue ? "font-bold" : ""} ${option.disabled ? "cursor-not-allowed bg-surface-light-grey text-text-grey opacity-60" : "active:bg-surface-light-grey"}`}
                >
                  <span className="block font-mono text-body-md text-on-surface">{option.label}</span>
                  {!compact && option.detail && <span className="block font-body text-body-md text-text-grey">{option.detail}</span>}
                  {option.capacity && (
                    <span className={compact ? "mt-1 block" : "mt-2 block"}>
                      <span className="mb-1 block font-label text-body-md text-on-surface">
                        {remaining.toFixed(2)} CBM available
                      </span>
                      {hasValidCap && (
                        <span aria-hidden="true" className={`block overflow-hidden rounded-full bg-outline-variant/30 ${compact ? "h-1.5" : "h-2"}`}>
                          <span
                            className={`block h-full rounded-full ${ratio >= 0.9 ? "bg-status-held" : ratio >= 0.75 ? "bg-status-pending" : "bg-status-available"}`}
                            style={{ width: `${pct}%` }}
                          />
                        </span>
                      )}
                    </span>
                  )}
              </li>
            );
          })}
        </ul>
      )}
      {open && query.trim() && filtered.length === 0 && (
        <p role="status" className="absolute inset-x-0 top-full z-30 mt-1 w-full rounded-lg border border-outline-variant bg-surface-white px-3 py-3 font-body text-body-md text-on-surface shadow-elevation-3">No matching locations. Check the label or search again.</p>
      )}
      {scanMessage && <p role="status" className="mt-2 font-body text-body-md text-on-surface">{scanMessage}</p>}
    </div>
  );
}
