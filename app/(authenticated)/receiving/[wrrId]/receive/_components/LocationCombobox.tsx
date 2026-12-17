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

  // Synchronize query when controlled value or options change
  useEffect(() => {
    if (!isFocused) {
      setQuery(selected?.label ?? "");
    }
  }, [selectedValue, selected?.label, isFocused]);

  const sortedOptions = useMemo(
    () => [...options].sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: "base" })),
    [options],
  );

  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (showAllOnFocus || !normalized) return sortedOptions;
    return sortedOptions.filter((option) => [option.id, option.label, option.detail].filter(Boolean).join(" ").toLowerCase().includes(normalized));
  }, [sortedOptions, query, showAllOnFocus]);

  const selectedLabelPattern = selected
    ? `^(?:${Array.from(selected.label, (character) =>
        "\\^$.*+?()[]{}|".includes(character) ? `\\${character}` : character,
      ).join("")})$`
    : "(?!)";

  function choose(option: LocationOption) {
    if (option.disabled) return;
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
          setShowAllOnFocus(true);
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
            setScanMessage("Location not found. Scan an active location or choose a suggestion.");
          }
        }}
        onBlur={() => {
          setIsFocused(false);
          setOpen(false);
          setShowAllOnFocus(false);
          setActiveIndex(-1);
          setScanMessage("");
          setQuery(selected?.label ?? "");
        }}
        className="h-14 w-full rounded-lg border-2 border-outline-variant bg-surface-white px-3 font-body text-body-md text-on-surface placeholder:text-text-grey focus:outline-hidden focus:ring-4 focus:ring-brand-navy"
      />
      {selected?.capacity && (() => {
        const occupied = Number(selected.capacity.occupied) || 0;
        const maximum = Number(selected.capacity.maximum) || 0;
        const remaining = Math.max(0, Number(selected.capacity.remaining ?? maximum - occupied) || 0);
        const ratio = maximum > 0 ? Math.min(1, Math.max(0, occupied / maximum)) : 0;
        return <div className="mt-2" aria-label={`Storage availability at ${selected.label}`}>
          <div className="mb-1 flex justify-between gap-2 text-sm font-medium text-on-surface"><span>Storage availability</span><span>{remaining.toFixed(2)} / {maximum.toFixed(2)} CBM free</span></div>
          {maximum > 0 && <div className="h-2 overflow-hidden rounded-full bg-outline-variant/30" role="progressbar" aria-valuemin={0} aria-valuemax={maximum} aria-valuenow={Math.min(maximum, occupied)} aria-label={`${occupied.toFixed(2)} of ${maximum.toFixed(2)} CBM occupied`}><div className={`h-full rounded-full ${ratio >= 0.9 ? "bg-status-held" : ratio >= 0.75 ? "bg-status-pending" : "bg-status-available"}`} style={{ width: `${ratio * 100}%` }} /></div>}
        </div>;
      })()}
      {open && filtered.length > 0 && (
        <ul id={`${id}-suggestions`} role="listbox" aria-label="Location suggestions" className={`absolute left-0 top-full z-30 mt-1 w-[min(32rem,calc(100vw-2rem))] min-w-full max-w-[calc(100vw-2rem)] overflow-auto rounded-lg border border-outline-variant bg-surface-white py-1 shadow-elevation-3 ${compact ? "max-h-44" : "max-h-64"}`}>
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
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => choose(option)}
                  className={`min-h-14 w-full cursor-pointer px-3 py-3 text-left ${activeIndex === index ? "bg-primary/10 ring-2 ring-inset ring-primary" : ""} ${option.id === selectedValue ? "font-bold" : ""} ${option.disabled ? "cursor-not-allowed bg-surface-light-grey text-text-grey opacity-60" : "active:bg-surface-light-grey"}`}
                >
                  <span className="block font-mono text-body-md text-on-surface">{option.label}</span>
                  {!compact && option.detail && <span className="block font-body text-body-md text-text-grey">{option.detail}</span>}
                  {option.capacity && (
                    <span className={compact ? "mt-1 block" : "mt-2 block"}>
                      <span className={`mb-1 flex flex-wrap justify-between gap-x-2 font-label text-on-surface ${compact ? "text-label-xs" : "text-body-md"}`}>
                        <span>{compact ? "Available" : "Remaining"}</span>
                        <span>{remaining.toFixed(2)} / {maximum.toFixed(2)} CBM</span>
                      </span>
                      <span className="sr-only">{occupied.toFixed(2)} CBM occupied</span>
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
